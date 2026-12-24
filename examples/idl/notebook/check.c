/* Calls every function of the C-written notebook (notebook.c) the way a
   consumer does. The `c-examples` conformance lane builds both files with the
   address and undefined-behavior sanitizers and runs this program. */
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "notebook_buffer.h"

#define CHECK(cond)                                                       \
    do {                                                                  \
        if (!(cond)) {                                                    \
            fprintf(stderr, "check.c:%d: failed: %s\n", __LINE__, #cond); \
            exit(1);                                                      \
        }                                                                 \
    } while (0)

static int32_t add(
    notebook_Notebook* book, uint64_t id, const char* text,
    notebook_error* err) {
    notebook_str tag = notebook_str_of("tag");
    notebook_Note note = {
        .id = id,
        .text = notebook_str_of(text),
        .tags = {.items = &tag, .len = 1}};
    notebook_writer w = {0};
    notebook_Note_write(&w, &note);
    CHECK(!w.failed);
    memset(err, 0xAB, sizeof *err); /* the call must not read it */
    notebook_Notebook_add(book, notebook_writer_run(&w), err);
    notebook_writer_free(&w);
    return err->code;
}

/* A reviewer that rejects empty notes, fails on "boom", and calls back into
   the notebook to prove no lock is held. */
typedef struct {
    notebook_Notebook* book;
    int calls;
    int freed;
} Review;

static bool approve(void* ctx, notebook_run run, notebook_error* out_err) {
    Review* review = ctx;
    review->calls++;
    notebook_Note note;
    CHECK(notebook_Note_decode(run.ptr, run.len, &note));
    bool boom = note.text.len == 4 && memcmp(note.text.ptr, "boom", 4) == 0;
    bool approved = note.text.len != 0;
    notebook_Note_free(&note);

    notebook_error err;
    notebook_Notebook_NotesIterator* iter =
        notebook_Notebook_notes(review->book, &err);
    CHECK(err.code == 0);
    notebook_Notebook_NotesIterator_destroy(iter);

    if (boom) notebook_error_set(out_err, -4, (const uint8_t*)"boom", 4);
    return approved;
}

static void review_free(void* ctx) {
    ((Review*)ctx)->freed++;
}

static const notebook_Reviewer_vtable REVIEW = {
    sizeof REVIEW, 0, review_free, approve};
static const notebook_Reviewer_vtable SHORT = {
    offsetof(notebook_Reviewer_vtable, approve), 0, review_free, NULL};
static const notebook_Reviewer_vtable BROKEN = {8, 0, review_free, approve};

/* Waits for one completion. */
typedef struct {
    pthread_mutex_t lock;
    pthread_cond_t done;
    int completions;
    int32_t code;
    size_t notes;
} Wait;

static void completed(void* context, notebook_error* err, notebook_run result) {
    Wait* wait = context;
    int32_t code = err != NULL ? err->code : 0;
    size_t notes = 0;
    if (err != NULL) {
        notebook_error_free(err);
    } else {
        notebook_buf_list_Note all;
        CHECK(notebook_buf_list_Note_take(result, &all));
        notes = all.len;
        notebook_buf_list_Note_free(&all);
    }
    pthread_mutex_lock(&wait->lock);
    wait->completions++;
    wait->code = code;
    wait->notes = notes;
    pthread_cond_signal(&wait->done);
    pthread_mutex_unlock(&wait->lock);
}

static Wait export_all(
    const notebook_Notebook* book, uint32_t delay_ms, bool cancel) {
    Wait wait = {
        .lock = PTHREAD_MUTEX_INITIALIZER, .done = PTHREAD_COND_INITIALIZER};
    notebook_cancel_token* token = notebook_cancel_token_create();
    notebook_Notebook_export_all(book, delay_ms, token, completed, &wait);
    if (cancel) notebook_cancel_token_cancel(token);
    notebook_cancel_token_destroy(token); /* the call holds its own reference */
    pthread_mutex_lock(&wait.lock);
    while (wait.completions == 0) pthread_cond_wait(&wait.done, &wait.lock);
    pthread_mutex_unlock(&wait.lock);
    return wait;
}

int main(void) {
    CHECK(notebook_abi_version() == NOTEBOOK_ABI_VERSION);
    CHECK(notebook_contract_check() == NULL);

    notebook_error err;
    notebook_Notebook* book = notebook_Notebook_new(&err);
    CHECK(err.code == 0 && book != NULL);
    CHECK(add(book, 1, "first", &err) == 0);

    /* Records and typed errors. */
    notebook_Note note;
    CHECK(
        notebook_Note_take(notebook_Notebook_get(book, 1, &err), &note) &&
        err.code == 0);
    CHECK(note.id == 1 && note.text.len == 5 && note.tags.len == 1);
    notebook_Note_free(&note);

    notebook_run none = notebook_Notebook_get(book, 9, &err);
    CHECK(none.ptr == NULL && err.code == notebook_NotebookError_NotFound);
    notebook_NotebookError_NotFound_payload payload;
    CHECK(notebook_NotebookError_NotFound_payload_decode(
        err.payload_ptr, err.payload_len, &payload));
    CHECK(payload.id == 9);
    notebook_NotebookError_NotFound_payload_free(&payload);
    notebook_error_clear(&err);

    const uint8_t junk[] = {1, 2, 3};
    notebook_Notebook_add(book, (notebook_run){junk, sizeof junk}, &err);
    CHECK(err.code == -3);
    notebook_error_clear(&err);

    /* Callbacks: approved, rejected, failed, missing, and malformed. */
    Review review = {.book = book};
    notebook_Notebook_review_with(
        book, (notebook_Reviewer){&review, &REVIEW}, &err);
    CHECK(err.code == 0);
    CHECK(add(book, 2, "second", &err) == 0);
    CHECK(add(book, 3, "", &err) == notebook_NotebookError_Rejected);
    notebook_error_clear(&err);
    CHECK(add(book, 3, "boom", &err) == -4);
    CHECK(err.message_len == 4 && memcmp(err.message_ptr, "boom", 4) == 0);
    notebook_error_clear(&err);
    CHECK(review.calls == 3 && review.freed == 0);

    Review older = {.book = book};
    notebook_Notebook_review_with(
        book, (notebook_Reviewer){&older, &SHORT}, &err);
    CHECK(err.code == 0 && review.freed == 1);
    CHECK(add(book, 3, "third", &err) == -4);
    notebook_error_clear(&err);

    Review broken = {.book = book};
    notebook_Notebook_review_with(
        book, (notebook_Reviewer){&broken, &BROKEN}, &err);
    CHECK(err.code == -3 && broken.freed == 0); /* not adopted */
    notebook_error_clear(&err);
    notebook_Notebook_review_with(
        NULL, (notebook_Reviewer){&broken, &REVIEW}, &err);
    CHECK(err.code == -3 && broken.freed == 1); /* adopted, then released */
    notebook_error_clear(&err);

    notebook_Notebook_review_with(book, (notebook_Reviewer){NULL, NULL}, &err);
    CHECK(err.code == 0 && older.freed == 1 && older.calls == 0);

    /* The iterator keeps the notebook alive. */
    notebook_Notebook* other = notebook_Notebook_clone(book);
    CHECK(other == book);
    notebook_Notebook_NotesIterator* iter =
        notebook_Notebook_notes(other, &err);
    notebook_Notebook_destroy(other);
    CHECK(
        notebook_Notebook_NotesIterator_next(iter, NULL, &err) == 0 &&
        err.code == -3);
    notebook_error_clear(&err);
    uint64_t next_id = 1;
    notebook_run item;
    while (notebook_Notebook_NotesIterator_next(iter, &item, &err) == 1) {
        CHECK(notebook_Note_take(item, &note));
        CHECK(note.id == next_id++);
        notebook_Note_free(&note);
    }
    CHECK(err.code == 0 && next_id == 3);
    notebook_Notebook_NotesIterator_destroy(iter);

    /* Async: a result, a cancellation, and a marshalling failure. */
    Wait wait = export_all(book, 1, false);
    CHECK(wait.completions == 1 && wait.code == 0 && wait.notes == 2);
    wait = export_all(book, 60000, true);
    CHECK(wait.completions == 1 && wait.code == -5);
    wait = export_all(NULL, 0, false);
    CHECK(wait.completions == 1 && wait.code == -3);

    notebook_Notebook_destroy(book);
    printf("notebook: ok\n");
    return 0;
}
