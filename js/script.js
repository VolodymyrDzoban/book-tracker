// Обрано фреймворк Vue 3, оскільки його глобальна CDN-збірка працює напряму в браузері без додаткової трансляції JSX через Babel та дозволяє декларативно керувати списком книг, фільтрацією, локальними сховищами (localStorage / IndexedDB) і пошуком через реактивний стан.

// Базова адреса Open Library Search API.
const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';

// Ключі для роботи з localStorage та параметри схеми IndexedDB
const LOCAL_STORAGE_KEY = 'bookTrackerItems';
const MIGRATION_FLAG_KEY = 'bookTrackerMigrated';
const DB_NAME = 'BookTrackerDB';
const DB_VERSION = 1;
const STORE_NAME = 'books';

console.log("script.js підключено");

// ============================================================================
// Модель даних Варіанта 9
// Кожен запис книги у сховищі "books" (keyPath: "id") містить поля:
// id (число), title (рядок), author (рядок), pages (число),
// status ('not-reading' | 'reading' | 'finished'), finished (boolean), rating (1..5).
// ============================================================================
const DEFAULT_BOOKS = [
    { id: 1, title: "Book 1", author: "Іван Франко", pages: 100, finished: true, status: "finished", rating: 5 },
    { id: 2, title: "Book 2", author: "Іван Багряний", pages: 221, finished: false, status: "reading", rating: 5 },
    { id: 3, title: "Book 3", author: "Тарас Шевченко", pages: 307, finished: true, status: "finished", rating: 5 },
    { id: 4, title: "Book 4", author: "Валер'ян Підмогильний", pages: 438, finished: false, status: "not-reading", rating: 4 },
    { id: 5, title: "Book 5", author: "Михайло Коцюбинський", pages: 618, finished: true, status: "finished", rating: 5 }
];

// Допоміжна функція нормалізації запису книги (гарантує наявність id, rating, pages, status)
function normalizeBook(book, fallbackId) {
    const validStatuses = ['not-reading', 'reading', 'finished'];
    const status = validStatuses.includes(book.status)
        ? book.status
        : (book.finished ? 'finished' : 'not-reading');
    const ratingNum = Number(book.rating);

    return {
        id: Number(book.id) || fallbackId,
        title: String(book.title || 'Без назви'),
        author: String(book.author || 'Невідомий автор'),
        pages: Number(book.pages) > 0 ? Number(book.pages) : 100,
        status,
        finished: status === 'finished',
        rating: Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? ratingNum : 5
    };
}

// ============================================================================
// Збереження та читання даних із localStorage (JSON.stringify / JSON.parse)
// ============================================================================

// Синхронно серіалізує масив книг у формат JSON та зберігає в localStorage.
function saveToLocalStorage(items) {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
    } catch (error) {
        console.error('Помилка запису в localStorage:', error);
    }
}

// Синхронно зчитує та розбирає масив книг із localStorage із захистом try/catch.
function loadFromLocalStorage() {
    try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.map((item, idx) => normalizeBook(item, idx + 1));
    } catch (error) {
        console.error('Пошкоджені дані в localStorage:', error);
        return [];
    }
}

// ============================================================================
// Асинхронна робота з IndexedDB (сховище "books", keyPath: "id")
// ============================================================================

// Відкриває базу даних BookTrackerDB (версія 1) та створює object store "books".
function openDB() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window) || !window.indexedDB) {
            reject(new Error('IndexedDB не підтримується у цьому браузері або режимі перегляду.'));
            return;
        }

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Не вдалося відкрити базу IndexedDB.'));
    });
}

// (Create / Update). Додає нову книгу або оновлює наявну за тим самим id через put().
async function addItem(item) {
    const db = await openDB();
    const plainItem = normalizeBook(item, item.id);

    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(plainItem);
        tx.oncomplete = () => {
            db.close();
            resolve(plainItem);
        };
        tx.onerror = () => {
            db.close();
            reject(tx.error);
        };
    });
}

// Оновлює запис книги у сховищі "books" через put().
async function updateItem(item) {
    return addItem(item);
}

// Повертає масив усіх збережених книг зі сховища "books" у транзакції readonly.
async function getAllItems() {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).getAll();

        request.onsuccess = () => {
            const items = Array.isArray(request.result)
                ? request.result.map((item, idx) => normalizeBook(item, idx + 1))
                : [];
            db.close();
            resolve(items);
        };
        request.onerror = () => {
            db.close();
            reject(request.error);
        };
    });
}

// Видаляє книгу зі сховища "books" за її унікальним ключем id.
async function deleteItem(id) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(Number(id));
        tx.oncomplete = () => {
            db.close();
            resolve();
        };
        tx.onerror = () => {
            db.close();
            reject(tx.error);
        };
    });
}

// ============================================================================
// Одноразова міграція даних із localStorage в IndexedDB
// ============================================================================

// Перевіряє, чи порожнє сховище "books" у IndexedDB, переносить дані з localStorage
// (або заповнює стартовим набором книг при першому запуску) і ставить прапорець міграції.
async function migrateFromLocalStorageIfNeeded() {
    // Якщо в localStorage ще ніколи не було записів і міграція не виконувалась,
    // ініціалізуємо localStorage стартовим списком книг, щоб продемонструвати міграцію.
    if (!localStorage.getItem(LOCAL_STORAGE_KEY) && localStorage.getItem(MIGRATION_FLAG_KEY) !== 'true') {
        saveToLocalStorage(DEFAULT_BOOKS);
    }

    const existingInDB = await getAllItems();
    const isAlreadyMigrated = localStorage.getItem(MIGRATION_FLAG_KEY) === 'true';

    if (existingInDB.length === 0 && !isAlreadyMigrated) {
        const localItems = loadFromLocalStorage();
        const itemsToMigrate = localItems.length > 0 ? localItems : DEFAULT_BOOKS;

        for (const book of itemsToMigrate) {
            await addItem(book);
        }

        localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
        console.log(`Одноразову міграцію з localStorage в IndexedDB виконано (${itemsToMigrate.length} книг).`);
        return await getAllItems();
    }

    // Якщо прапорець ще не стояв, але дані в IndexedDB вже є — фіксуємо прапорець
    if (!isAlreadyMigrated) {
        localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
    }

    return existingInDB;
}

// Функція для обчислення загальної кількості сторінок прочитаних книг
function totalReadPages(books) {
    let total = 0;

    for (const book of books) {
        if (book.finished) {
            total += book.pages;
        } else {
            console.log(`Book "${book.title}" is not finished yet. Pages: ${book.pages}`);
        }
    }

    return total;
}

const pagesPerDay = (pages, days) => Math.round(pages / days);

// ============================================================================
// Компонент BookRow
// Приймає дані через props (id, title, author, pages, status, rating).
// Передає події батьківському компоненту:
// - toggle-status(id): циклічне перемикання статусу Не почато -> Читається -> Прочитано
// - update-rating({ id, rating }): зміна рейтингу книги (оновлює запис через put)
// - delete-book(id): видалення книги зі сховища IndexedDB
// ============================================================================
const BookRow = {
    props: {
        id: {
            type: Number,
            required: true
        },
        title: {
            type: String,
            required: true
        },
        author: {
            type: String,
            required: true
        },
        pages: {
            type: Number,
            required: true
        },
        status: {
            type: String,
            required: true
        },
        rating: {
            type: Number,
            default: 5
        }
    },
    emits: ['toggle-status', 'update-rating', 'delete-book'],
    computed: {
        statusText() {
            const labels = {
                'not-reading': 'Не почато',
                'reading': 'Читається',
                'finished': 'Прочитано'
            };
            return labels[this.status] || 'Не почато';
        },
        isFinished() {
            return this.status === 'finished';
        }
    },
    methods: {
        onToggleClick() {
            this.$emit('toggle-status', this.id);
        },
        onRatingChange(event) {
            this.$emit('update-rating', {
                id: this.id,
                rating: Number(event.target.value)
            });
        },
        onDeleteClick() {
            this.$emit('delete-book', this.id);
        }
    },
    template: `
        <article
            class="book-card"
            :class="{ unread: !isFinished }"
            :data-pages="pages"
        >
            <div class="book-card-header">
                <h3>{{ title }}</h3>
                <button
                    type="button"
                    class="book-delete-btn"
                    :aria-label="'Видалити книгу ' + title"
                    title="Видалити книгу"
                    @click="onDeleteClick"
                >
                    ✕
                </button>
            </div>
            <p><strong>Автор: </strong><span>{{ author }}</span></p>
            <p><strong>Сторінок: </strong><span>{{ pages }}</span></p>
            <p class="book-rating-row">
                <strong>Оцінка: </strong>
                <select
                    class="book-rating-select"
                    :value="rating"
                    :aria-label="'Оцінка книги ' + title"
                    @change="onRatingChange"
                >
                    <option :value="5">5 ★</option>
                    <option :value="4">4 ★</option>
                    <option :value="3">3 ★</option>
                    <option :value="2">2 ★</option>
                    <option :value="1">1 ★</option>
                </select>
            </p>
            <p class="book-status-row">
                <strong>Статус: </strong>
                <button
                    type="button"
                    class="book-status-badge"
                    :data-book-status="status"
                    :aria-label="'Змінити статус книги ' + title + ' (поточний: ' + statusText + ')'"
                    title="Натисніть, щоб перемкнути статус по колу: Не почато → Читається → Прочитано"
                    @click="onToggleClick"
                >
                    {{ statusText }}
                </button>
            </p>
            <div
                class="status-indicator"
                :class="status"
                role="button"
                tabindex="0"
                title="Натисніть, щоб перемкнути статус по колу: Не почато → Читається → Прочитано"
                :aria-label="'Індикатор статусу книги ' + title + ': натисніть для перемикання'"
                @click="onToggleClick"
                @keydown.enter.prevent="onToggleClick"
                @keydown.space.prevent="onToggleClick"
            ></div>
        </article>
    `
};

// ============================================================================
// Батьківський застосунок Vue 3
// ============================================================================
Vue.createApp({
    components: {
        BookRow
    },
    data() {
        return {
            // Масив книг, який завантажується з IndexedDB через await getAllItems()
            books: [],
            // Обраний фільтр статусу ('all' | 'reading' | 'finished' | 'not-reading')
            statusFilter: 'all',
            // Повідомлення про помилку доступу до IndexedDB (Крок 11)
            storageError: '',

            // Реактивний стан форми додавання книги
            newBook: {
                title: '',
                author: '',
                pages: '',
                status: 'reading',
                rating: 5
            },

            // Реактивний стан пошуку книг через Open Library API
            searchQuery: '',
            lastSearchQuery: '',
            searchStatus: '',
            searchError: false,
            isSearching: false,
            searchResults: []
        };
    },
    computed: {
        // Фільтр за статусом застосовується до масиву, отриманого з getAllItems()
        filteredBooks() {
            if (this.statusFilter === 'all') {
                return this.books;
            }
            return this.books.filter(book => book.status === this.statusFilter);
        },
        // Похідні значення для блоку статистики читання
        finishedCount() {
            return this.books.filter(book => book.status === 'finished').length;
        },
        readingCount() {
            return this.books.filter(book => book.status === 'reading').length;
        },
        notReadingCount() {
            return this.books.filter(book => book.status === 'not-reading').length;
        },
        finishedPagesTotal() {
            return totalReadPages(this.books);
        }
    },
    methods: {
        // Завантажує актуальний список книг з IndexedDB (або з localStorage у разі збою)
        async refreshBooksFromDB() {
            try {
                const dbBooks = await getAllItems();
                this.books = dbBooks;
                // Синхронізуємо резервну копію в localStorage після кожної зміни стану
                saveToLocalStorage(this.books);
            } catch (error) {
                console.error('Помилка читання з IndexedDB:', error);
                this.storageError = 'Сховище IndexedDB недоступне (можливо, увімкнено приватний режим). Дані збережено у резервному сховищі localStorage.';
                this.books = loadFromLocalStorage();
            }
        },

        // Обчислює наступний унікальний id для нової книги
        getNextId() {
            if (this.books.length === 0) return 1;
            return Math.max(...this.books.map(b => Number(b.id) || 0)) + 1;
        },

        // Зміна статусу книги по колу
        // Не почато -> Читається -> Прочитано -> Не почато
        // Оновлює запис у сховищі "books" через put (updateItem) та оновлює список через getAllItems()
        async toggleStatus(id) {
            const book = this.books.find(item => item.id === id);
            if (!book) return;

            const nextStatusMap = {
                'not-reading': 'reading',
                'reading': 'finished',
                'finished': 'not-reading'
            };

            const nextStatus = nextStatusMap[book.status] || 'not-reading';
            const updatedBook = {
                ...book,
                status: nextStatus,
                finished: nextStatus === 'finished'
            };

            try {
                await updateItem(updatedBook);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося оновити статус у IndexedDB:', error);
                this.storageError = 'Не вдалося оновити запис у IndexedDB. Зміни збережено у localStorage.';
                book.status = updatedBook.status;
                book.finished = updatedBook.finished;
                saveToLocalStorage(this.books);
            }
        },

        // Оновлення рейтингу книги через put (updateItem)
        async updateRating({ id, rating }) {
            const book = this.books.find(item => item.id === id);
            if (!book) return;

            const updatedBook = {
                ...book,
                rating: Number(rating)
            };

            try {
                await updateItem(updatedBook);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося оновити оцінку в IndexedDB:', error);
                this.storageError = 'Не вдалося оновити оцінку в IndexedDB. Зміни збережено у localStorage.';
                book.rating = updatedBook.rating;
                saveToLocalStorage(this.books);
            }
        },

        // Видалення книги з IndexedDB та оновлення списку
        async removeBook(id) {
            try {
                await deleteItem(id);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося видалити книгу з IndexedDB:', error);
                this.storageError = 'Не вдалося видалити книгу з IndexedDB. Зміни застосовано в localStorage.';
                this.books = this.books.filter(book => book.id !== id);
                saveToLocalStorage(this.books);
            }
        },

        // Перевіряє, що назва книги не порожня
        validateTitle(inputEl) {
            if (!inputEl) return;
            inputEl.setCustomValidity(
                String(this.newBook.title).trim() ? '' : 'Будь ласка, введіть назву книги.'
            );
        },

        // Перевіряє ім’я автора та забороняє цифри
        validateAuthor(inputEl) {
            if (!inputEl) return;
            const author = String(this.newBook.author).trim();

            if (!author) {
                inputEl.setCustomValidity('Будь ласка, введіть ім’я автора.');
            } else if (/\d/.test(author)) {
                inputEl.setCustomValidity('Ім’я автора не повинно містити цифр.');
            } else {
                inputEl.setCustomValidity('');
            }
        },

        // Перевіряє, що кількість сторінок — ціле число від 1 до 10000
        validatePages(inputEl) {
            if (!inputEl) return;
            const rawValue = String(inputEl.value).trim();
            const pages = Number(rawValue);

            if (!rawValue) {
                inputEl.setCustomValidity('Будь ласка, введіть кількість сторінок.');
            } else if (!/^[0-9]+$/.test(rawValue) || !Number.isSafeInteger(pages)) {
                inputEl.setCustomValidity('Введіть цілу кількість сторінок цифрами, без експоненційного запису.');
            } else if (pages <= 0 || pages > 10000) {
                inputEl.setCustomValidity('Кількість сторінок повинна бути числом від 1 до 10000.');
            } else {
                inputEl.setCustomValidity('');
            }
        },

        // Блокує символи, що дозволяють експоненційний або від’ємний запис
        blockInvalidNumberKeys(event) {
            if (['e', 'E', '+', '-'].includes(event.key)) {
                event.preventDefault();
            }
        },

        // Ініціалізує тексти валідації для полів форми додавання книги
        initFormValidation() {
            this.validateTitle(this.$refs.titleInput);
            this.validateAuthor(this.$refs.authorInput);
            this.validatePages(this.$refs.pagesInput);
        },

        // Додає нову книгу в IndexedDB через addItem (put) та оновлює список
        async handleAddBook() {
            const title = String(this.newBook.title).trim();
            const author = String(this.newBook.author).trim();
            const pages = Number(this.newBook.pages);
            const status = this.newBook.status;
            const rating = Number(this.newBook.rating) || 5;

            const createdBook = {
                id: this.getNextId(),
                title,
                author,
                pages,
                finished: status === 'finished',
                status,
                rating
            };

            try {
                await addItem(createdBook);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося зберегти нову книгу в IndexedDB:', error);
                this.storageError = 'Не вдалося зберегти книгу в IndexedDB. Книгу збережено в localStorage.';
                this.books.push(createdBook);
                saveToLocalStorage(this.books);
            }

            // Скидаємо поля форми до початкових значень
            this.newBook.title = '';
            this.newBook.author = '';
            this.newBook.pages = '';
            this.newBook.status = 'reading';
            this.newBook.rating = 5;

            this.$nextTick(() => {
                this.initFormValidation();
            });
        },

        // Виконує пошук книг через Open Library API та оновлює реактивний стан
        async searchBooks(query) {
            this.lastSearchQuery = query;
            this.searchStatus = 'Шукаємо книги…';
            this.searchError = false;
            this.searchResults = [];
            this.isSearching = true;

            try {
                const params = new URLSearchParams({ q: query, limit: '12' });
                const response = await fetch(`${OPEN_LIBRARY_SEARCH_URL}?${params}`);
                if (!response.ok) {
                    throw new Error(`Open Library returned ${response.status}`);
                }
                const data = await response.json();

                if (!Array.isArray(data.docs)) {
                    throw new Error('Open Library response does not contain a docs array');
                }

                if (data.docs.length === 0) {
                    this.searchStatus = 'За цим запитом книг не знайдено.';
                    return;
                }
                console.log(data);

                this.searchResults = data.docs.slice(0, 12).map((book, index) => ({
                    key: book.key || `${book.title || 'book'}-${index}`,
                    title: book.title || 'Назва невідома',
                    author: book.author_name?.join(', ') || 'Не вказаний',
                    year: book.first_publish_year || 'Невідомий'
                }));
                this.searchStatus = 'Перші 12 результатів.';
            } catch (error) {
                console.error('Помилка пошуку книг:', error);
                this.searchStatus = '';
                this.searchError = true;
            } finally {
                this.isSearching = false;
            }
        },

        // Запускає пошук за введеною назвою книги
        handleSearchSubmit() {
            const query = this.searchQuery.trim();

            if (!query) {
                this.searchStatus = 'Введіть назву книги для пошуку.';
                if (this.$refs.searchInput) {
                    this.$refs.searchInput.focus();
                }
                return;
            }

            this.searchBooks(query);
        },

        // Повторює останній пошуковий запит після помилки
        retrySearch() {
            if (this.lastSearchQuery) {
                this.searchBooks(this.lastSearchQuery);
            }
        }
    },
    async mounted() {
        this.initFormValidation();

        // Виконуємо одноразову міграцію з localStorage в IndexedDB
        // та завантажуємо список книг через await getAllItems()
        try {
            const booksFromDB = await migrateFromLocalStorageIfNeeded();
            this.books = booksFromDB;
            saveToLocalStorage(this.books);
        } catch (error) {
            console.error('Помилка ініціалізації IndexedDB:', error);
            this.storageError = 'Локальна база даних IndexedDB недоступна у цьому режимі перегляду. Застосунок працює з резервним сховищем localStorage.';
            const fallbackBooks = loadFromLocalStorage();
            this.books = fallbackBooks.length > 0 ? fallbackBooks : DEFAULT_BOOKS;
            saveToLocalStorage(this.books);
        }

        const total = this.finishedPagesTotal;
        console.log(`Total pages of finished books: ${total}`);

        const days = 10;
        const pagesPerDayResult = pagesPerDay(total, days);
        console.log(`Pages to read per day over ${days} days: ${pagesPerDayResult}`);
    }
}).mount('#app');