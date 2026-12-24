#!/usr/bin/env bash
# Conformance lanes for the c target. Run through conformance/run.sh,
# which builds the sample producers, generates bindings, and exports the
# shared environment (see conformance/lib.sh); each lane compiles one
# consumer against a sample's generated `c/` directory as-is (the ABI header
# plus the value-buffer helper header) and must exit 0.
set -uo pipefail
. "$(dirname "$0")/../lib.sh"
require_tools c clang

# c_consumer <sample> <source>: compile conformance/c/<source> against the
# sample's generated headers with warnings as errors and the address and
# undefined-behavior sanitizers, link the sample's cdylib, and run it.
c_consumer() {
    local sample=$1 src=$2
    local lib=${sample//-/_}
    local exe="$OUT/c_${lib}"
    clang -std=c11 -Wall -Wextra -Werror -g -fsanitize=address,undefined \
        -I "$GENROOT/$sample/c" -I "$ROOT/conformance/c" \
        "$ROOT/conformance/c/$src" -L "$LIBDIR" -l"$lib" -lpthread -lm -o "$exe" \
        && "$exe"
}

c_calculator() { c_consumer calculator calculator.c; }
c_codec() { c_consumer codec codec.c; }
c_kvstore() { c_consumer kvstore kvstore.c; }

# Producer lane: unlike every other lane (which *consumes* a prebuilt cdylib),
# this compiles a C library that *implements* the generated calculator header,
# including every runtime and contract symbol a hand-written producer must
# export, under hidden default visibility (-fvisibility=hidden, the release
# norm and the MSVC default). The header tags each prototype with
# CALCULATOR_API, so the definitions stay exported; the lane checks each one
# with `nm`. Regression oracle for
# https://github.com/weavefoundry/weaveffi/issues/23.
c_producer_exports() {
    local incdir="$GENROOT/calculator/c"
    local lib="$OUT/libcalc_producer.$EXT"
    clang -std=c11 -Wall -Wextra -Werror -shared -fPIC -fvisibility=hidden \
        -I "$incdir" "$ROOT/conformance/c/producer.c" -lm -o "$lib" \
        || { echo "producer compile failed" >&2; return 1; }
    local syms
    syms=$(nm -g --defined-only "$lib" 2>/dev/null) || syms=$(nm -gU "$lib" 2>/dev/null)
    # Every contract function the header declares (one per declaration).
    local contracts
    contracts=$(grep -o 'calculator_contract_[0-9a-f]\{16\}' "$incdir/calculator.h" | sort -u)
    [ -n "$contracts" ] || { echo "no contract functions in calculator.h" >&2; return 1; }
    local sym
    # shellcheck disable=SC2086
    for sym in calculator_add calculator_divide calculator_greet calculator_parse \
        calculator_sqrt calculator_mean calculator_running_total \
        calculator_abi_version \
        calculator_error_set calculator_error_set_payload calculator_error_clear \
        calculator_error_free calculator_alloc calculator_run_free \
        calculator_cancel_token_create \
        calculator_cancel_token_cancel calculator_cancel_token_is_cancelled \
        calculator_cancel_token_destroy calculator_debug_live $contracts; do
        if ! printf '%s\n' "$syms" | grep -Eq "(^| )_?${sym}\$"; then
            echo "symbol '$sym' not exported under hidden visibility from $lib" >&2
            printf '%s\n' "$syms" | head -40 >&2
            return 1
        fi
    done
    if printf '%s\n' "$syms" | grep -q 'weaveffi'; then
        echo "a hand-written producer must not need any weaveffi_* symbol" >&2
        return 1
    fi
    # Drive the hand-written producer through the same header.
    clang -std=c11 -Wall -Wextra -Werror -I "$incdir" -I "$ROOT/conformance/c" \
        "$ROOT/conformance/c/producer_check.c" -L "$OUT" -lcalc_producer \
        -o "$OUT/c_producer_check" \
        && DYLD_LIBRARY_PATH="$OUT:${DYLD_LIBRARY_PATH:-}" \
            LD_LIBRARY_PATH="$OUT:${LD_LIBRARY_PATH:-}" "$OUT/c_producer_check"
}

# The producers the docs show (examples/idl/greeter and examples/idl/notebook
# in C, and examples/idl/wordlist in C++): generate each one's headers from its
# IDL, build it with its check program under the address and undefined-behavior
# sanitizers, and run it. The greeter also builds as the shared library Getting
# Started describes, and that page's C consumer (examples/getting-started/main.c)
# runs against its Rust producer.
c_examples() {
    local name dir
    for name in greeter notebook; do
        dir="$OUT/c_example_$name"
        cargo run -q --bin weaveffi -- generate "examples/idl/$name/$name.yml" \
            --target c --out "$dir" --quiet || return 1
        clang -std=c11 -Wall -Wextra -Werror -g -fsanitize=address,undefined \
            -I "$dir/c" "examples/idl/$name/$name.c" "examples/idl/$name/check.c" \
            -lpthread -o "$dir/check" \
            && "$dir/check" || return 1
    done

    dir="$OUT/c_example_wordlist"
    cargo run -q --bin weaveffi -- generate examples/idl/wordlist/wordlist.yml \
        --target c --out "$dir" --quiet || return 1
    local san=(-Wall -Wextra -Werror -g -fsanitize=address,undefined -I "$dir/c")
    clang -std=c11 "${san[@]}" -c examples/idl/wordlist/runtime.c -o "$dir/runtime.o" \
        && clang++ -std=c++17 "${san[@]}" examples/idl/wordlist/wordlist.cpp \
            examples/idl/wordlist/check.cpp "$dir/runtime.o" -lpthread -o "$dir/check" \
        && "$dir/check" || return 1

    clang -shared -fPIC -I "$OUT/c_example_greeter/c" examples/idl/greeter/greeter.c \
        -o "$OUT/c_example_greeter/libgreeter.$EXT" || return 1

    dir="$OUT/c_example_mathlib"
    cargo rustc -q -p mathlib --lib --crate-type cdylib \
        && cargo run -q --bin weaveffi -- generate --library "$LIBDIR/libmathlib.$EXT" \
            --target c --out "$dir" --quiet \
        && clang -std=c11 "${san[@]}" -I "$dir/c" examples/getting-started/main.c \
            -L "$LIBDIR" -lmathlib -o "$dir/main" \
        && [ "$("$dir/main" 2>&1 | sort)" = "$(printf '%s\n' '2 + 3 = 5' \
            'Hello, C!' 'error 1: division by zero' | sort)" ] \
        && echo "getting-started: ok"
}

lane c-calculator c_calculator
lane c-codec c_codec
lane c-kvstore c_kvstore
lane c-producer-exports c_producer_exports
lane c-examples c_examples

finish_lanes
