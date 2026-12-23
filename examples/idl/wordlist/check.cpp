// Calls the C++ word list (wordlist.cpp and runtime.c) the way a consumer
// does. The `c-examples` conformance lane builds the files and runs this
// program.
#include <cstdio>
#include <cstring>
#include <string>
#include <thread>

#include "wordlist_buffer.h"

#define CHECK(cond)                                                    \
    if (!(cond)) {                                                     \
        std::fprintf(stderr, "wordlist: line %d: %s\n", __LINE__, #cond); \
        return 1;                                                      \
    }

static wordlist_run run_of(const char* s) {
    return {reinterpret_cast<const uint8_t*>(s), std::strlen(s)};
}

static bool error_is(wordlist_error* err, int32_t code, const char* message) {
    bool same = err->code == code && err->message_len == std::strlen(message) &&
                std::memcmp(err->message_ptr, message, err->message_len) == 0;
    wordlist_error_clear(err);
    return same;
}

int main() {
    CHECK(wordlist_abi_version() == WORDLIST_ABI_VERSION);
    CHECK(wordlist_contract_check() == nullptr);

    wordlist_error err;
    std::memset(&err, 0xff, sizeof err); // never read before it's written
    wordlist_WordList* list = wordlist_WordList_new(&err);
    CHECK(list != nullptr && err.code == 0);

    wordlist_run none = wordlist_WordList_longest(list, &err);
    CHECK(err.code == 0 && none.len == 0);

    CHECK(wordlist_WordList_add(list, run_of("fig"), &err) && err.code == 0);
    CHECK(!wordlist_WordList_add(list, run_of("fig"), &err) && err.code == 0);
    CHECK(wordlist_WordList_add(list, run_of("apple"), &err) && err.code == 0);

    // An exception from the class, and input that breaks the ABI's rules.
    CHECK(!wordlist_WordList_add(list, run_of("a b"), &err));
    CHECK(error_is(&err, wordlist_WordError_InvalidWord, "\"a b\" isn't a word"));
    CHECK(!wordlist_WordList_add(list, run_of("\xff"), &err));
    CHECK(error_is(&err, -3, "the string isn't UTF-8"));
    CHECK(!wordlist_WordList_add(list, {nullptr, 4}, &err));
    CHECK(error_is(&err, -3, "null string"));
    CHECK(!wordlist_WordList_add(nullptr, run_of("fig"), &err));
    CHECK(error_is(&err, -3, "self is null"));

    // Another thread keeps its own reference.
    wordlist_WordList* shared = wordlist_WordList_clone(list);
    std::thread other([shared] {
        wordlist_error e;
        for (int i = 0; i < 100; i++)
            wordlist_WordList_add(shared, run_of(std::to_string(i % 7).c_str()), &e);
        wordlist_WordList_destroy(shared);
    });
    for (int i = 0; i < 100; i++)
        wordlist_run_free(wordlist_WordList_longest(list, &err));
    other.join();

    wordlist_run longest = wordlist_WordList_longest(list, &err);
    CHECK(longest.len == 5 && std::memcmp(longest.ptr, "apple", 5) == 0);
    wordlist_run_free(longest);

    wordlist_buf_list_string words;
    CHECK(wordlist_buf_list_string_take(
        wordlist_WordList_words(list, &err), &words));
    CHECK(words.len == 9);
    wordlist_buf_list_string_free(&words);

    wordlist_WordList_destroy(list);
    std::printf("wordlist: ok\n");
    return 0;
}
