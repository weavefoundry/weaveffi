// A producer written in C++: it wraps an existing class in the header
// `weaveffi generate` wrote for wordlist.yml (bindings/c/wordlist.h).

// ANCHOR: class
#include <algorithm>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

// The class you already have. It knows nothing about WeaveFFI.
class Dictionary {
public:
    bool add(const std::string& word) {
        if (word.empty() || word.find(' ') != std::string::npos)
            throw std::invalid_argument("\"" + word + "\" isn't a word");
        return words_.insert(word).second;
    }
    std::string longest() const {
        auto it = std::max_element(
            words_.begin(), words_.end(),
            [](auto& a, auto& b) { return a.size() < b.size(); });
        return it == words_.end() ? std::string() : *it;
    }
    std::vector<std::string> words() const {
        return {words_.begin(), words_.end()};
    }

private:
    std::set<std::string> words_;
};
// ANCHOR_END: class

// ANCHOR: guarded
#define WORDLIST_BUILD // export the symbols on Windows
#include <atomic>
#include <cstring>
#include <mutex>
#include <new>

#include "wordlist_buffer.h" // includes wordlist.h

WORDLIST_DEFINE_CONTRACT

// Input that breaks the ABI's rules, reported as -3.
struct BadInput : std::runtime_error {
    using std::runtime_error::runtime_error;
};

static void fail(wordlist_error* out_err, int32_t code, const char* message) {
    wordlist_error_set(
        out_err, code, reinterpret_cast<const uint8_t*>(message),
        std::strlen(message));
}

// Runs the body of an exported function. An exception becomes an error, and the
// function returns the zero value. Nothing is thrown past this point.
template <typename Body>
static auto guarded(wordlist_error* out_err, Body body) noexcept
    -> decltype(body()) {
    std::memset(out_err, 0, sizeof *out_err); // success: a cleared error
    try {
        return body();
    } catch (const std::invalid_argument& e) {
        fail(out_err, wordlist_WordError_InvalidWord, e.what());
    } catch (const BadInput& e) {
        fail(out_err, -3, e.what());
    } catch (const std::exception& e) {
        fail(out_err, -2, e.what());
    } catch (...) {
        fail(out_err, -2, "unknown C++ exception");
    }
    return decltype(body())();
}
// ANCHOR_END: guarded

// ANCHOR: values
static std::string to_string(wordlist_run run) {
    if (run.len != 0 && run.ptr == nullptr) throw BadInput("null string");
    if (!wordlist_reader_utf8(run.ptr, run.len))
        throw BadInput("the string isn't UTF-8");
    return std::string(reinterpret_cast<const char*>(run.ptr), run.len);
}

// Copies bytes into a run that the consumer frees with wordlist_run_free.
static wordlist_run to_run(const void* data, size_t len) {
    if (len == 0) return {nullptr, 0};
    uint8_t* copy = wordlist_alloc(len);
    if (copy == nullptr) throw std::bad_alloc();
    std::memcpy(copy, data, len);
    return {copy, len};
}
// ANCHOR_END: values

// ANCHOR: object
struct wordlist_WordList {
    std::atomic<size_t> refs{1};
    std::mutex lock;
    Dictionary words;
};

// Methods take a const pointer that means "borrowed," not "immutable."
static wordlist_WordList& borrow(const wordlist_WordList* self) {
    if (self == nullptr) throw BadInput("self is null");
    return *const_cast<wordlist_WordList*>(self);
}

wordlist_WordList* wordlist_WordList_new(wordlist_error* out_err) {
    return guarded(out_err, [] { return new wordlist_WordList; });
}

wordlist_WordList* wordlist_WordList_clone(const wordlist_WordList* self) {
    if (self != nullptr) borrow(self).refs.fetch_add(1);
    return const_cast<wordlist_WordList*>(self);
}

void wordlist_WordList_destroy(wordlist_WordList* self) {
    if (self != nullptr && self->refs.fetch_sub(1) == 1) delete self;
}
// ANCHOR_END: object

// ANCHOR: methods
bool wordlist_WordList_add(
    const wordlist_WordList* self, wordlist_run word, wordlist_error* out_err) {
    return guarded(out_err, [&] {
        auto& list = borrow(self);
        auto text = to_string(word);
        std::lock_guard<std::mutex> hold(list.lock);
        return list.words.add(text);
    });
}

wordlist_run wordlist_WordList_longest(
    const wordlist_WordList* self, wordlist_error* out_err) {
    return guarded(out_err, [&] {
        auto& list = borrow(self);
        std::lock_guard<std::mutex> hold(list.lock);
        auto text = list.words.longest();
        return to_run(text.data(), text.size());
    });
}

wordlist_run wordlist_WordList_words(
    const wordlist_WordList* self, wordlist_error* out_err) {
    return guarded(out_err, [&] {
        auto& list = borrow(self);
        std::vector<std::string> words;
        {
            std::lock_guard<std::mutex> hold(list.lock);
            words = list.words.words();
        }
        // Frees the writer's memory on every path, an exception included.
        struct Writer : wordlist_writer {
            Writer() : wordlist_writer{} {}
            ~Writer() { wordlist_writer_free(this); }
        } w;
        wordlist_writer_put_len(&w, words.size());
        for (auto& word : words)
            wordlist_writer_put_string(&w, {word.data(), word.size()});
        if (w.failed) throw std::bad_alloc();
        return to_run(w.ptr, w.len);
    });
}
// ANCHOR_END: methods
