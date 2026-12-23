/* The runtime surface every producer exports, in C. It's the same for every
   library except for the prefix. */
#define WORDLIST_BUILD /* export the symbols on Windows */
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>

#include "wordlist.h"

uint32_t wordlist_abi_version(void) { return WORDLIST_ABI_VERSION; }

/* One allocator for every run: returned strings and buffers, error messages
   and payloads, and runs a consumer allocates. calloc's alignment is at
   least 8 on every supported platform. */
uint8_t* wordlist_alloc(size_t len) { return len != 0 ? calloc(len, 1) : NULL; }
void wordlist_run_free(wordlist_run run) { free((void*)run.ptr); }

static const uint8_t* copy(const uint8_t* ptr, size_t len) {
    uint8_t* run = wordlist_alloc(len);
    if (run != NULL) memcpy(run, ptr, len);
    return run;
}

void wordlist_error_clear(wordlist_error* err) {
    if (err == NULL) return;
    free((void*)err->message_ptr);
    free((void*)err->payload_ptr);
    memset(err, 0, sizeof *err);
}

void wordlist_error_free(wordlist_error* err) {
    wordlist_error_clear(err);
    free(err);
}

void wordlist_error_set(
    wordlist_error* err, int32_t code, const uint8_t* message_ptr,
    size_t message_len) {
    if (err == NULL) return;
    wordlist_error_clear(err);
    err->code = code;
    if (message_ptr != NULL && message_len != 0) {
        err->message_ptr = copy(message_ptr, message_len);
        err->message_len = err->message_ptr != NULL ? message_len : 0;
    }
}

void wordlist_error_set_payload(
    wordlist_error* err, const uint8_t* ptr, size_t len) {
    if (err == NULL) return;
    free((void*)err->payload_ptr);
    err->payload_ptr = ptr != NULL && len != 0 ? copy(ptr, len) : NULL;
    err->payload_len = err->payload_ptr != NULL ? len : 0;
}

/* Cancel tokens (this API has no async functions, but every library exports
   the same runtime surface). */
struct wordlist_cancel_token {
    atomic_int refs;
    atomic_bool cancelled;
};

wordlist_cancel_token* wordlist_cancel_token_create(void) {
    wordlist_cancel_token* token = malloc(sizeof *token);
    if (token != NULL) {
        atomic_init(&token->refs, 1);
        atomic_init(&token->cancelled, false);
    }
    return token;
}

void wordlist_cancel_token_cancel(wordlist_cancel_token* token) {
    if (token != NULL) atomic_store(&token->cancelled, true);
}

bool wordlist_cancel_token_is_cancelled(const wordlist_cancel_token* token) {
    return token != NULL &&
           atomic_load(&((wordlist_cancel_token*)token)->cancelled);
}

void wordlist_cancel_token_destroy(wordlist_cancel_token* token) {
    if (token != NULL && atomic_fetch_sub(&token->refs, 1) == 1) free(token);
}

/* Leak counters: kind -1 is 0 because this producer doesn't count. */
uint64_t wordlist_debug_live(int32_t kind) {
    (void)kind;
    return 0;
}
