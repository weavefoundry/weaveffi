/* Calls the C-written greeter (greeter.c) the way a consumer does. The
   `c-examples` conformance lane builds both files and runs this program. */
#include <stdio.h>
#include <string.h>

#include "greeter.h"

int main(void) {
    if (greeter_abi_version() != GREETER_ABI_VERSION) return 1;
    if (greeter_contract_check() != NULL) return 2;

    greeter_error err;
    if (greeter_add(2, 3, &err) != 5 || err.code != 0) return 3;

    greeter_run name = {(const uint8_t*)"Ada", 3};
    greeter_run text = greeter_greet(name, &err);
    if (err.code != 0 || text.len != 11 ||
        memcmp(text.ptr, "Hello, Ada!", 11) != 0)
        return 4;
    greeter_run_free(text);

    printf("greeter: ok\n");
    return 0;
}
