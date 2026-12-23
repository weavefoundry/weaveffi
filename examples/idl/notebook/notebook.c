/* A producer written in C with an object, records, typed errors, a callback,
   an iterator, and an async function. It implements the headers `weaveffi
   generate` wrote for notebook.yml (bindings/c/notebook.h and
   notebook_buffer.h) with POSIX threads. The guide to C producers includes it
   region by region, and `check.c` calls it the way a consumer does. */
/* ANCHOR: setup */
#define NOTEBOOK_BUILD /* export the symbols on Windows */
#define _POSIX_C_SOURCE 200809L /* for nanosleep under -std=c11 */
#include <inttypes.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "notebook_buffer.h" /* includes notebook.h */

/* One contract function per declaration, as the header computed them. */
NOTEBOOK_DEFINE_CONTRACT
/* ANCHOR_END: setup */

/* ANCHOR: helpers */
static const notebook_run EMPTY = {NULL, 0};

/* This example stops when memory runs out. A library that must survive that
   reports it as an error instead. */
static void* allocated(void* ptr) {
    if (ptr == NULL) abort();
    return ptr;
}

/* out_err may hold garbage, so write it without reading it. */
static void succeed(notebook_error* out_err) {
    memset(out_err, 0, sizeof *out_err);
}

static void fail(notebook_error* out_err, int32_t code, const char* message) {
    succeed(out_err);
    notebook_error_set(out_err, code, (const uint8_t*)message, strlen(message));
}
/* ANCHOR_END: helpers */

/* ANCHOR: records */
/* Decode a record the caller lent. Use `_decode`, never `_take`: the run
   belongs to the caller. */
static bool read_note(notebook_run run, notebook_Note* out) {
    if (run.ptr == NULL && run.len != 0) return false;
    return notebook_Note_decode(run.ptr, run.len, out);
}

/* Hand a writer's bytes to the consumer. They're copied, because the consumer
   frees the result with notebook_run_free and the writer has an allocator of
   its own. */
static notebook_run return_run(notebook_writer* w) {
    notebook_run out = {NULL, w->len};
    if (w->failed) abort();
    if (w->len != 0) {
        uint8_t* copy = allocated(notebook_alloc(w->len));
        memcpy(copy, w->ptr, w->len);
        out.ptr = copy;
    }
    notebook_writer_free(w);
    return out;
}

/* Each call encodes a new run, for one reader. */
static notebook_run return_note(const notebook_Note* note) {
    notebook_writer w = {0};
    notebook_Note_write(&w, note);
    return return_run(&w);
}
/* ANCHOR_END: records */

/* ANCHOR: callback */
/* The consumer's reviewer, shared by the notebook and the calls using it. */
typedef struct {
    atomic_int refs;
    notebook_Reviewer cb;
    pthread_t home; /* the thread that passed the vtable */
} Reviewer;

static void reviewer_release(Reviewer* r) {
    if (r == NULL || atomic_fetch_sub(&r->refs, 1) != 1) return;
    /* The last reference is gone, so this runs exactly once. */
    if (r->cb.vtable->free != NULL) r->cb.vtable->free(r->cb.ctx);
    free(r);
}

static bool reviewer_approves(
    Reviewer* r, notebook_run note, notebook_error* out_err) {
    const notebook_Reviewer_vtable* vt = r->cb.vtable;
    /* An older consumer passes a shorter vtable, without the newer methods. */
    size_t needed = offsetof(notebook_Reviewer_vtable, approve) +
                    sizeof vt->approve;
    if (vt->size < needed || vt->approve == NULL) {
        fail(out_err, -4, "Reviewer.approve isn't implemented");
        return false;
    }
    if ((vt->flags & NOTEBOOK_VTABLE_THREAD_AFFINE) &&
        !pthread_equal(r->home, pthread_self())) {
        fail(out_err, -4, "callback called off its thread");
        return false;
    }
    notebook_error err = {0};
    bool approved = vt->approve(r->cb.ctx, note, &err);
    succeed(out_err);
    if (err.code != 0) {
        /* `approve` declares no errors, so any failure is -4. */
        notebook_error_set(out_err, -4, err.message_ptr, err.message_len);
        notebook_error_clear(&err);
        return false;
    }
    return approved;
}
/* ANCHOR_END: callback */

/* ANCHOR: object */
struct notebook_Notebook {
    atomic_int refs;
    pthread_mutex_t lock; /* guards the fields below */
    notebook_Note* notes;
    size_t len;
    Reviewer* reviewer; /* NULL for nobody */
};

notebook_Notebook* notebook_Notebook_new(notebook_error* out_err) {
    succeed(out_err);
    notebook_Notebook* self = allocated(calloc(1, sizeof *self));
    atomic_init(&self->refs, 1);
    pthread_mutex_init(&self->lock, NULL);
    return self; /* one reference, which the consumer releases with _destroy */
}

notebook_Notebook* notebook_Notebook_clone(const notebook_Notebook* self) {
    notebook_Notebook* same = (notebook_Notebook*)self;
    if (same != NULL) atomic_fetch_add(&same->refs, 1);
    return same;
}

void notebook_Notebook_destroy(notebook_Notebook* self) {
    if (self == NULL || atomic_fetch_sub(&self->refs, 1) != 1) return;
    for (size_t i = 0; i < self->len; i++) notebook_Note_free(&self->notes[i]);
    free(self->notes);
    reviewer_release(self->reviewer);
    pthread_mutex_destroy(&self->lock);
    free(self);
}
/* ANCHOR_END: object */

/* ANCHOR: review_with */
void notebook_Notebook_review_with(
    const notebook_Notebook* self, notebook_Reviewer reviewer,
    notebook_error* out_err) {
    Reviewer* r = NULL;
    if (reviewer.vtable != NULL) {
        if (reviewer.vtable->size <
            offsetof(notebook_Reviewer_vtable, approve)) {
            fail(out_err, -3, "reviewer: incomplete vtable header");
            return;
        }
        /* From here on the callback is ours to free, even if the call fails. */
        r = allocated(calloc(1, sizeof *r));
        atomic_init(&r->refs, 1);
        r->cb = reviewer;
        r->home = pthread_self();
    }
    if (self == NULL) {
        reviewer_release(r);
        fail(out_err, -3, "self is null");
        return;
    }
    notebook_Notebook* book = (notebook_Notebook*)self;
    pthread_mutex_lock(&book->lock);
    Reviewer* old = book->reviewer;
    book->reviewer = r;
    pthread_mutex_unlock(&book->lock);
    reviewer_release(old);
    succeed(out_err);
}
/* ANCHOR_END: review_with */

/* ANCHOR: add */
void notebook_Notebook_add(
    const notebook_Notebook* self, notebook_run note, notebook_error* out_err) {
    /* Decode first, so that even a call that fails takes what it was given. */
    notebook_Note decoded;
    if (!read_note(note, &decoded)) {
        fail(out_err, -3, "note: malformed value buffer");
        return;
    }
    if (self == NULL) {
        notebook_Note_free(&decoded);
        fail(out_err, -3, "self is null");
        return;
    }
    succeed(out_err);

    /* Take a reference to the reviewer and call it without the lock, because
       it may call back into this notebook. */
    notebook_Notebook* book = (notebook_Notebook*)self;
    pthread_mutex_lock(&book->lock);
    Reviewer* reviewer = book->reviewer;
    if (reviewer != NULL) atomic_fetch_add(&reviewer->refs, 1);
    pthread_mutex_unlock(&book->lock);
    if (reviewer != NULL) {
        /* Encode the note again for the reviewer: a run has one reader. */
        notebook_run lent = return_note(&decoded);
        bool approved = reviewer_approves(reviewer, lent, out_err);
        notebook_run_free(lent);
        reviewer_release(reviewer);
        if (!approved) {
            if (out_err->code == 0) {
                fail(
                    out_err, notebook_NotebookError_Rejected,
                    "the reviewer rejected the note");
            }
            notebook_Note_free(&decoded);
            return;
        }
    }

    pthread_mutex_lock(&book->lock);
    book->notes =
        allocated(realloc(book->notes, (book->len + 1) * sizeof *book->notes));
    book->notes[book->len++] = decoded;
    pthread_mutex_unlock(&book->lock);
}
/* ANCHOR_END: add */

/* ANCHOR: get */
notebook_run notebook_Notebook_get(
    const notebook_Notebook* self, uint64_t id, notebook_error* out_err) {
    if (self == NULL) {
        fail(out_err, -3, "self is null");
        return EMPTY;
    }
    notebook_run found = EMPTY;
    notebook_Notebook* book = (notebook_Notebook*)self;
    pthread_mutex_lock(&book->lock);
    for (size_t i = 0; i < book->len && found.ptr == NULL; i++) {
        if (book->notes[i].id == id) found = return_note(&book->notes[i]);
    }
    pthread_mutex_unlock(&book->lock);
    if (found.ptr != NULL) {
        succeed(out_err);
        return found;
    }

    /* A code with fields carries them as an encoded payload. */
    char message[48];
    snprintf(message, sizeof message, "no note with id %" PRIu64, id);
    fail(out_err, notebook_NotebookError_NotFound, message);
    notebook_NotebookError_NotFound_payload payload = {.id = id};
    notebook_writer w = {0};
    notebook_NotebookError_NotFound_payload_write(&w, &payload);
    notebook_error_set_payload(out_err, w.ptr, w.len); /* copies the bytes */
    notebook_writer_free(&w);
    return EMPTY;
}
/* ANCHOR_END: get */

/* ANCHOR: iterator */
struct notebook_Notebook_NotesIterator {
    /* A reference, so the notebook outlives the loop. */
    notebook_Notebook* book;
    size_t next;
    atomic_flag busy;
};

notebook_Notebook_NotesIterator* notebook_Notebook_notes(
    const notebook_Notebook* self, notebook_error* out_err) {
    if (self == NULL) {
        fail(out_err, -3, "self is null");
        return NULL;
    }
    succeed(out_err);
    notebook_Notebook_NotesIterator* iter = allocated(calloc(1, sizeof *iter));
    iter->book = notebook_Notebook_clone(self);
    atomic_flag_clear(&iter->busy);
    return iter;
}

int32_t notebook_Notebook_NotesIterator_next(
    notebook_Notebook_NotesIterator* iter, notebook_run* out_item,
    notebook_error* out_err) {
    if (iter == NULL || out_item == NULL) {
        fail(out_err, -3, "iter or out_item is null");
        return 0;
    }
    if (atomic_flag_test_and_set(&iter->busy)) {
        fail(out_err, -3, "the iterator is already being advanced");
        return 0;
    }
    succeed(out_err);
    int32_t more = 0;
    pthread_mutex_lock(&iter->book->lock);
    if (iter->next < iter->book->len) {
        *out_item = return_note(&iter->book->notes[iter->next++]);
        more = 1;
    }
    pthread_mutex_unlock(&iter->book->lock);
    atomic_flag_clear(&iter->busy);
    return more;
}

void notebook_Notebook_NotesIterator_destroy(
    notebook_Notebook_NotesIterator* iter) {
    if (iter == NULL) return;
    notebook_Notebook_destroy(iter->book);
    free(iter);
}
/* ANCHOR_END: iterator */

/* ANCHOR: token */
struct notebook_cancel_token {
    atomic_int refs;
    atomic_bool cancelled;
};

notebook_cancel_token* notebook_cancel_token_create(void) {
    notebook_cancel_token* token = allocated(malloc(sizeof *token));
    atomic_init(&token->refs, 1);
    atomic_init(&token->cancelled, false);
    return token;
}

void notebook_cancel_token_cancel(notebook_cancel_token* token) {
    if (token != NULL) atomic_store(&token->cancelled, true);
}

bool notebook_cancel_token_is_cancelled(const notebook_cancel_token* token) {
    return token != NULL &&
           atomic_load(&((notebook_cancel_token*)token)->cancelled);
}

void notebook_cancel_token_destroy(notebook_cancel_token* token) {
    if (token != NULL && atomic_fetch_sub(&token->refs, 1) == 1) free(token);
}
/* ANCHOR_END: token */

/* ANCHOR: async */
typedef struct {
    notebook_Notebook* book;
    uint32_t delay_ms;
    notebook_cancel_token* token;
    notebook_Notebook_export_all_callback callback;
    void* context;
} Export;

/* Complete the call: exactly once, with a heap-allocated error on failure
   (the consumer releases it with notebook_error_free). */
static void export_failed(
    notebook_Notebook_export_all_callback callback, void* context, int32_t code,
    const char* message) {
    if (callback == NULL) return; /* the consumer discards the result */
    notebook_error* err = allocated(malloc(sizeof *err));
    fail(err, code, message);
    callback(context, err, EMPTY);
}

static void export_release(Export* job) {
    notebook_Notebook_destroy(job->book);
    notebook_cancel_token_destroy(job->token);
    free(job);
}

static void* export_run(void* arg) {
    Export* job = arg;
    const struct timespec tick = {0, 1000000}; /* one millisecond */
    bool cancelled = notebook_cancel_token_is_cancelled(job->token);
    for (uint32_t ms = 0; ms < job->delay_ms && !cancelled; ms++) {
        nanosleep(&tick, NULL);
        cancelled = notebook_cancel_token_is_cancelled(job->token);
    }
    /* Encode the result only if somebody will read it. */
    notebook_writer w = {0};
    if (!cancelled && job->callback != NULL) {
        pthread_mutex_lock(&job->book->lock);
        notebook_buf_list_Note all = {
            .items = job->book->notes, .len = job->book->len};
        notebook_buf_list_Note_write(&w, &all);
        pthread_mutex_unlock(&job->book->lock);
    }

    /* Release what the call held, then complete it. */
    notebook_Notebook_export_all_callback callback = job->callback;
    void* context = job->context;
    export_release(job);
    if (cancelled) {
        export_failed(callback, context, -5, "cancelled");
    } else if (callback != NULL) {
        callback(context, NULL, return_run(&w));
    }
    return NULL;
}

void notebook_Notebook_export_all(
    const notebook_Notebook* self, uint32_t delay_ms,
    notebook_cancel_token* cancel_token,
    notebook_Notebook_export_all_callback callback, void* context) {
    if (self == NULL) { /* there's no out_err: every failure arrives here */
        export_failed(callback, context, -3, "self is null");
        return;
    }
    /* The consumer may release its arguments as soon as this function returns,
       so take references (and copy any run) first. */
    Export* job = allocated(malloc(sizeof *job));
    *job = (Export){notebook_Notebook_clone(self), delay_ms, cancel_token,
                    callback, context};
    if (cancel_token != NULL) atomic_fetch_add(&cancel_token->refs, 1);

    pthread_t thread;
    if (pthread_create(&thread, NULL, export_run, job) == 0) {
        pthread_detach(thread);
        return;
    }
    export_release(job);
    export_failed(callback, context, -1, "couldn't start a thread");
}
/* ANCHOR_END: async */

/* ANCHOR: runtime */
uint32_t notebook_abi_version(void) { return NOTEBOOK_ABI_VERSION; }

/* One allocator for every run: returned values, error messages and payloads,
   and runs a consumer allocates. calloc's alignment is at least 8 on every
   supported platform. */
uint8_t* notebook_alloc(size_t len) {
    return len != 0 ? calloc(len, 1) : NULL;
}
void notebook_run_free(notebook_run run) {
    free((void*)run.ptr);
}

static const uint8_t* copy(const uint8_t* ptr, size_t len) {
    if (ptr == NULL || len == 0) return NULL;
    return memcpy(allocated(notebook_alloc(len)), ptr, len);
}

void notebook_error_clear(notebook_error* err) {
    if (err == NULL) return;
    free((void*)err->message_ptr);
    free((void*)err->payload_ptr);
    memset(err, 0, sizeof *err);
}

void notebook_error_free(notebook_error* err) {
    notebook_error_clear(err);
    free(err);
}

void notebook_error_set(
    notebook_error* err, int32_t code, const uint8_t* message_ptr,
    size_t message_len) {
    if (err == NULL) return;
    notebook_error_clear(err);
    err->code = code;
    err->message_ptr = copy(message_ptr, message_len);
    err->message_len = err->message_ptr != NULL ? message_len : 0;
}

void notebook_error_set_payload(
    notebook_error* err, const uint8_t* ptr, size_t len) {
    if (err == NULL) return;
    free((void*)err->payload_ptr);
    err->payload_ptr = copy(ptr, len);
    err->payload_len = err->payload_ptr != NULL ? len : 0;
}

/* Leak counters: every kind, -1 included, is 0 because this producer doesn't
   count. */
uint64_t notebook_debug_live(int32_t kind) {
    (void)kind;
    return 0;
}
/* ANCHOR_END: runtime */
