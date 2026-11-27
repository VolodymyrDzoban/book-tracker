// Обрано фреймворк Vue 3 (CDN без збірки) + власний клієнтський hash-based роутер без фреймворк-роутера.
// Hash-роутинг (location.hash + hashchange) працює без серверних налаштувань навіть через file://.

const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';
// Локальний API-ендпоінт Node.js/Express сервера
const LOCAL_BOOKS_API_URL = '/api/books';

const LOCAL_STORAGE_KEY = 'bookTrackerItems';
const MIGRATION_FLAG_KEY = 'bookTrackerMigrated';
const DB_NAME = 'BookTrackerDB';
const DB_VERSION = 1;
const STORE_NAME = 'books';

const VALID_STATUSES = ['not-reading', 'reading', 'finished'];
const STATUS_LABELS = {
    'not-reading': 'Не почато',
    'reading': 'Читається',
    'finished': 'Прочитано'
};

console.log("script.js підключено");

// ============================================================================
// КП №15 (Аудит безпеки, Варіант 9):
// 1. XSS: у шаблонах Vue 3 заборонено v-html / innerHTML — усі поля користувача
//    (title, author) та відповіді API рендеряться через {{ ... }} (textContent).
//    Додатково нижче реалізовано escapeHtml() для безпечного екранування рядків.
// 2. Сховища: localStorage та IndexedDB зберігають лише метадані книг (без паролів і токенів).
// 3. Секрети: у клієнтському коді немає приватних ключів API.
// ============================================================================
function escapeHtml(str) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };
    return String(str).replace(/[&<>"']/g, (ch) => map[ch]);
}

// ============================================================================
// Модель даних Варіанта 9
// ============================================================================
const DEFAULT_BOOKS = [
    { id: 1, title: "Book 1", author: "Іван Франко", pages: 100, currentPage: 100, finished: true, status: "finished", rating: 5 },
    { id: 2, title: "Book 2", author: "Іван Багряний", pages: 221, currentPage: 110, finished: false, status: "reading", rating: 5 },
    { id: 3, title: "Book 3", author: "Тарас Шевченко", pages: 307, currentPage: 307, finished: true, status: "finished", rating: 5 },
    { id: 4, title: "Book 4", author: "Валер'ян Підмогильний", pages: 438, currentPage: 0, finished: false, status: "not-reading", rating: 4 },
    { id: 5, title: "Book 5", author: "Михайло Коцюбинський", pages: 618, currentPage: 618, finished: true, status: "finished", rating: 5 }
];

// ============================================================================
// КП №13: Клієнтський hash-based роутер (таблиця маршрутів, matchRoute, view-функції)
// ============================================================================

// View-функції оновлюють стан поточного екрану у єдиному контейнері <main id="router-view">,
// повторно використовуючи компонент BookRow та дані з IndexedDB без дублювання розмітки.
function renderHomeView(params, app) {
    app.currentView = 'home';
    app.routeParams = {};
    app.statusFilter = 'all';
    document.title = 'Усі книги — Трекер прочитаних книг';
}

function renderBookDetailView(params, app) {
    app.currentView = 'detail';
    app.routeParams = { id: params.id };
    document.title = `Книга #${params.id} — Трекер прочитаних книг`;
}

function renderStatusFilterView(params, app) {
    if (!VALID_STATUSES.includes(params.status)) {
        renderNotFoundView(app);
        return;
    }
    app.currentView = 'status';
    app.routeParams = { status: params.status };
    app.statusFilter = params.status;
    document.title = `${STATUS_LABELS[params.status]} — Трекер прочитаних книг`;
}

function renderAddBookView(params, app) {
    app.currentView = 'add';
    app.routeParams = {};
    document.title = 'Додати книгу — Трекер прочитаних книг';
    app.$nextTick(() => {
        app.initFormValidation();
    });
}

function renderSearchView(params, app) {
    app.currentView = 'search';
    app.routeParams = {};
    document.title = 'Знайти книги — Трекер прочитаних книг';
}

function renderNotFoundView(app) {
    app.currentView = 'not-found';
    app.routeParams = {};
    document.title = '404 — Сторінку не знайдено';
}

// Таблиця маршрутів Варіанта 9 («Трекер прочитаних книг»):
// "/" — головний список книг; "/books/:id" — сторінка деталей книги за id;
// "/status/:status" — фільтр за полем status; "/add" і "/search" — форма додавання та пошук API.
const routes = [
    { path: '/', view: renderHomeView },
    { path: '/books/:id', view: renderBookDetailView },
    { path: '/status/:status', view: renderStatusFilterView },
    { path: '/add', view: renderAddBookView },
    { path: '/search', view: renderSearchView }
];

// Нормалізує шлях із location.hash (завжди починається з "/")
function normalizeRoutePath(rawPath) {
    if (!rawPath) return '/';
    const cleaned = rawPath.startsWith('#') ? rawPath.slice(1) : rawPath;
    if (!cleaned || cleaned === '/') return '/';
    return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

// Зіставляє поточний шлях із таблицею routes та витягує параметри (:id, :status)
function matchRoute(path) {
    const normalized = normalizeRoutePath(path);
    const pathParts = normalized.split('/').filter(Boolean);

    for (const route of routes) {
        const routeParts = route.path.split('/').filter(Boolean);
        if (routeParts.length !== pathParts.length) continue;

        const params = {};
        const isMatch = routeParts.every((part, i) => {
            if (part.startsWith(':')) {
                params[part.slice(1)] = decodeURIComponent(pathParts[i]);
                return true;
            }
            return part === pathParts[i];
        });

        if (isMatch) {
            return { view: route.view, params };
        }
    }

    return null;
}

// Повертає поточний маршрут із location.hash
function getCurrentHashPath() {
    return normalizeRoutePath(location.hash.slice(1) || '/');
}

// Програмна навігація без перезавантаження сторінки
function navigate(path) {
    const normalized = normalizeRoutePath(path);
    const targetHash = `#${normalized}`;
    if (location.hash !== targetHash) {
        location.hash = targetHash;
    }
}

// ============================================================================
// КП №12: Функція обчислення прогресу читання «сторінка X із Y»
// ============================================================================
function calculateReadingProgress(currentPage, totalPages) {
    const safeTotal = Math.max(1, Math.floor(Number(totalPages) || 1));
    const safeCurrent = Math.min(safeTotal, Math.max(0, Math.floor(Number(currentPage) || 0)));
    const percent = Math.round((safeCurrent / safeTotal) * 100);

    return {
        currentPage: safeCurrent,
        totalPages: safeTotal,
        percent
    };
}

function normalizeBook(book, fallbackId) {
    const pages = Number(book.pages) > 0 ? Math.floor(Number(book.pages)) : 100;
    const status = VALID_STATUSES.includes(book.status)
        ? book.status
        : (book.finished ? 'finished' : 'not-reading');
    const ratingNum = Number(book.rating);

    let currentPage;
    if (status === 'not-reading') {
        currentPage = 0;
    } else if (status === 'finished') {
        currentPage = pages;
    } else if (
        book.currentPage !== undefined &&
        book.currentPage !== null &&
        book.currentPage !== '' &&
        !Number.isNaN(Number(book.currentPage))
    ) {
        const parsedPage = Math.min(pages, Math.max(0, Math.floor(Number(book.currentPage))));
        currentPage = pages > 1 ? Math.min(pages - 1, Math.max(1, parsedPage)) : 0;
    } else {
        currentPage = pages > 1 ? Math.max(1, Math.round(pages * 0.5)) : 0;
    }

    return {
        id: Number(book.id) || fallbackId,
        title: String(book.title || 'Без назви'),
        author: String(book.author || 'Невідомий автор'),
        pages,
        currentPage,
        status,
        finished: status === 'finished',
        rating: Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? ratingNum : 5
    };
}

// ============================================================================
// Робота з localStorage та IndexedDB (КП №11)
// ============================================================================

function saveToLocalStorage(items) {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
    } catch (error) {
        console.error('Помилка запису в localStorage:', error);
    }
}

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

async function updateItem(item) {
    return addItem(item);
}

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

async function migrateFromLocalStorageIfNeeded() {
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

    if (!isAlreadyMigrated) {
        localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
    }

    return existingInDB;
}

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
// Компонент BookRow (повторно використовується на маршрутах "/" та "/status/:status")
// Заголовок картки є SPA-посиланням <a href="#/books/:id" data-link>.
// ============================================================================
const BookRow = {
    props: {
        id: { type: Number, required: true },
        title: { type: String, required: true },
        author: { type: String, required: true },
        pages: { type: Number, required: true },
        currentPage: { type: Number, default: 0 },
        status: { type: String, required: true },
        rating: { type: Number, default: 5 }
    },
    emits: ['toggle-status', 'update-rating', 'update-progress', 'delete-book'],
    computed: {
        statusText() {
            return STATUS_LABELS[this.status] || 'Не почато';
        },
        isFinished() {
            return this.status === 'finished';
        },
        progress() {
            return calculateReadingProgress(this.currentPage, this.pages);
        },
        progressFillClass() {
            if (this.progress.percent >= 100) return 'reading-progress__fill--finished';
            if (this.progress.percent > 0) return 'reading-progress__fill--reading';
            return 'reading-progress__fill--not-reading';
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
        stepPage(delta) {
            const nextPage = Math.min(this.pages, Math.max(0, this.progress.currentPage + delta));
            if (nextPage === this.progress.currentPage) return;
            this.$emit('update-progress', {
                id: this.id,
                currentPage: nextPage
            });
        },
        onPageInputChange(event) {
            const raw = Number(event.target.value);
            const clamped = Number.isNaN(raw)
                ? this.progress.currentPage
                : Math.min(this.pages, Math.max(0, Math.floor(raw)));
            event.target.value = clamped;
            this.$emit('update-progress', {
                id: this.id,
                currentPage: clamped
            });
        },
        blockInvalidKeys(event) {
            if (['e', 'E', '+', '-', '.', ','].includes(event.key)) {
                event.preventDefault();
            }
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
                <h3>
                    <a
                        :href="'#/books/' + id"
                        data-link
                        class="book-title-link"
                        title="Відкрити сторінку деталей книги"
                    >
                        {{ title }}
                    </a>
                </h3>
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
            <p class="book-author"><strong>Автор: </strong><span>{{ author }}</span></p>

            <div class="reading-progress">
                <div class="reading-progress__meta">
                    <span>Стор. {{ progress.currentPage }} із {{ progress.totalPages }}</span>
                    <span class="reading-progress__percent">{{ progress.percent }}%</span>
                </div>
                <div
                    class="reading-progress__track"
                    role="progressbar"
                    :aria-valuenow="progress.currentPage"
                    aria-valuemin="0"
                    :aria-valuemax="progress.totalPages"
                    :aria-label="'Прогрес читання книги ' + title + ': сторінка ' + progress.currentPage + ' із ' + progress.totalPages"
                >
                    <div
                        class="reading-progress__fill"
                        :class="progressFillClass"
                        :style="{ width: progress.percent + '%' }"
                    ></div>
                </div>
                <div class="reading-progress__controls">
                    <button
                        type="button"
                        class="progress-step-btn"
                        :disabled="progress.currentPage <= 0"
                        :aria-label="'Зменшити сторінку книги ' + title + ' на 10'"
                        title="−10 сторінок"
                        @click="stepPage(-10)"
                    >
                        −10
                    </button>
                    <input
                        type="number"
                        class="progress-page-input"
                        :value="progress.currentPage"
                        min="0"
                        :max="progress.totalPages"
                        :aria-label="'Поточна сторінка книги ' + title"
                        @change="onPageInputChange"
                        @keydown="blockInvalidKeys"
                    >
                    <button
                        type="button"
                        class="progress-step-btn"
                        :disabled="progress.currentPage >= progress.totalPages"
                        :aria-label="'Збільшити сторінку книги ' + title + ' на 10'"
                        title="+10 сторінок"
                        @click="stepPage(10)"
                    >
                        +10
                    </button>
                </div>
            </div>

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
// Батьківський застосунок Vue 3 із інтегрованим клієнтським роутером
// ============================================================================
Vue.createApp({
    components: {
        BookRow
    },
    data() {
        return {
            // Стан клієнтського SPA-роутера (КП №13)
            currentPath: '/',
            currentView: 'home',
            routeParams: {},
            lastCreatedBook: null,

            books: [],
            statusFilter: 'all',
            storageError: '',

            newBook: {
                title: '',
                author: '',
                pages: '',
                currentPage: '',
                status: 'reading',
                rating: 5
            },

            searchQuery: '',
            lastSearchQuery: '',
            searchStatus: '',
            searchError: false,
            isSearching: false,
            searchResults: []
        };
    },
    computed: {
        // Заголовок сторінки списку залежно від поточного маршруту ("/" або "/status/:status")
        listPageTitle() {
            if (this.currentView === 'status' && STATUS_LABELS[this.routeParams.status]) {
                return `Мої книги — ${STATUS_LABELS[this.routeParams.status]}`;
            }
            return 'Мої книги';
        },
        // Знаходить книгу за параметром :id на маршруті "/books/:id"
        selectedBook() {
            if (this.currentView !== 'detail') return null;
            const targetId = Number(this.routeParams.id);
            if (!Number.isInteger(targetId)) return null;
            return this.books.find(book => book.id === targetId) || null;
        },
        selectedBookProgress() {
            if (!this.selectedBook) {
                return { currentPage: 0, totalPages: 1, percent: 0 };
            }
            return calculateReadingProgress(this.selectedBook.currentPage, this.selectedBook.pages);
        },
        isCurrentPageLocked() {
            const pages = Number(this.newBook.pages);
            if (this.newBook.status === 'not-reading' || this.newBook.status === 'finished') {
                return true;
            }
            return this.newBook.status === 'reading' && pages === 1;
        },
        currentPageMin() {
            const pages = Number(this.newBook.pages);
            if (this.newBook.status === 'not-reading') return 0;
            if (this.newBook.status === 'finished') {
                return Number.isSafeInteger(pages) && pages > 0 ? pages : 1;
            }
            return pages === 1 ? 0 : 1;
        },
        currentPageMax() {
            const pages = Number(this.newBook.pages);
            const hasValidTotal = Number.isSafeInteger(pages) && pages > 0;

            if (this.newBook.status === 'not-reading') return 0;
            if (this.newBook.status === 'finished') {
                return hasValidTotal ? pages : 10000;
            }
            if (!hasValidTotal) return 9999;
            return pages === 1 ? 0 : pages - 1;
        },
        currentPagePlaceholder() {
            const pages = Number(this.newBook.pages);
            const hasValidTotal = Number.isSafeInteger(pages) && pages > 0;

            if (this.newBook.status === 'not-reading') return '0';
            if (this.newBook.status === 'finished') {
                return hasValidTotal ? String(pages) : 'Заповниться автоматично';
            }
            if (hasValidTotal) {
                return pages === 1 ? '0' : `Від 1 до ${pages - 1}`;
            }
            return 'Введіть поточну сторінку...';
        },
        filteredBooks() {
            if (this.statusFilter === 'all') {
                return this.books;
            }
            return this.books.filter(book => book.status === this.statusFilter);
        },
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
        },
        totalPagesAll() {
            return this.books.reduce((sum, book) => sum + book.pages, 0);
        },
        totalCurrentPages() {
            return this.books.reduce((sum, book) => sum + book.currentPage, 0);
        },
        overallProgressPercent() {
            if (this.totalPagesAll === 0) return 0;
            return calculateReadingProgress(this.totalCurrentPages, this.totalPagesAll).percent;
        }
    },
    methods: {
        // КП №13 (Кроки 4, 7, 9): Визначає поточний шлях, зіставляє з routes і викликає view-функцію
        handleRouteChange() {
            const path = getCurrentHashPath();
            this.currentPath = path;

            const matched = matchRoute(path);
            if (matched) {
                matched.view(matched.params, this);
            } else {
                renderNotFoundView(this);
            }
        },

        // КП №13 (Крок 6): Перехоплення кліків по внутрішніх SPA-посиланнях <a data-link>
        handleDocumentLinkClick(event) {
            const link = event.target.closest('a[data-link]');
            if (!link) return;
            event.preventDefault();
            const href = link.getAttribute('href') || '#/';
            navigate(href);
        },

        // Перемикання фільтра статусу переводить користувача на відповідний маршрут /status/:status
        onStatusFilterChange(event) {
            const selected = event.target.value;
            if (selected === 'all') {
                navigate('/');
            } else {
                navigate(`/status/${selected}`);
            }
        },

        getStatusLabel(status) {
            return STATUS_LABELS[status] || 'Не почато';
        },

        getProgressFillClass(percent) {
            if (percent >= 100) return 'reading-progress__fill--finished';
            if (percent > 0) return 'reading-progress__fill--reading';
            return 'reading-progress__fill--not-reading';
        },

        stepSelectedBookPage(delta) {
            if (!this.selectedBook) return;
            const nextPage = Math.min(
                this.selectedBook.pages,
                Math.max(0, this.selectedBookProgress.currentPage + delta)
            );
            if (nextPage === this.selectedBookProgress.currentPage) return;
            this.updateProgress({ id: this.selectedBook.id, currentPage: nextPage });
        },

        onSelectedBookPageChange(event) {
            if (!this.selectedBook) return;
            const raw = Number(event.target.value);
            const clamped = Number.isNaN(raw)
                ? this.selectedBookProgress.currentPage
                : Math.min(this.selectedBook.pages, Math.max(0, Math.floor(raw)));
            event.target.value = clamped;
            this.updateProgress({ id: this.selectedBook.id, currentPage: clamped });
        },

        async refreshBooksFromDB() {
            try {
                const dbBooks = await getAllItems();
                this.books = dbBooks;
                saveToLocalStorage(this.books);
            } catch (error) {
                console.error('Помилка читання з IndexedDB:', error);
                this.storageError = 'Сховище IndexedDB недоступне (можливо, увімкнено приватний режим). Дані збережено у резервному сховищі localStorage.';
                this.books = loadFromLocalStorage();
            }
        },

        getNextId() {
            if (this.books.length === 0) return 1;
            return Math.max(...this.books.map(b => Number(b.id) || 0)) + 1;
        },

        async toggleStatus(id) {
            const book = this.books.find(item => item.id === id);
            if (!book) return;

            const nextStatusMap = {
                'not-reading': 'reading',
                'reading': 'finished',
                'finished': 'not-reading'
            };

            const nextStatus = nextStatusMap[book.status] || 'not-reading';
            let nextCurrentPage = book.currentPage;

            if (nextStatus === 'not-reading') {
                nextCurrentPage = 0;
            } else if (nextStatus === 'finished') {
                nextCurrentPage = book.pages;
            } else if (nextCurrentPage <= 0 || nextCurrentPage >= book.pages) {
                nextCurrentPage = Math.min(book.pages, Math.max(1, Math.round(book.pages * 0.25)));
            }

            const updatedBook = {
                ...book,
                status: nextStatus,
                finished: nextStatus === 'finished',
                currentPage: nextCurrentPage
            };

            try {
                await updateItem(updatedBook);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося оновити статус у IndexedDB:', error);
                this.storageError = 'Не вдалося оновити запис у IndexedDB. Зміни збережено у localStorage.';
                book.status = updatedBook.status;
                book.finished = updatedBook.finished;
                book.currentPage = updatedBook.currentPage;
                saveToLocalStorage(this.books);
            }
        },

        async updateProgress({ id, currentPage }) {
            const book = this.books.find(item => item.id === id);
            if (!book) return;

            const { currentPage: clampedPage } = calculateReadingProgress(currentPage, book.pages);

            let nextStatus = 'reading';
            if (clampedPage === 0) {
                nextStatus = 'not-reading';
            } else if (clampedPage >= book.pages) {
                nextStatus = 'finished';
            }

            const updatedBook = {
                ...book,
                currentPage: clampedPage,
                status: nextStatus,
                finished: nextStatus === 'finished'
            };

            try {
                await updateItem(updatedBook);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося оновити прогрес читання в IndexedDB:', error);
                this.storageError = 'Не вдалося оновити прогрес у IndexedDB. Зміни збережено у localStorage.';
                book.currentPage = updatedBook.currentPage;
                book.status = updatedBook.status;
                book.finished = updatedBook.finished;
                saveToLocalStorage(this.books);
            }
        },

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

        async removeBook(id) {
            const wasOnDetail = this.currentView === 'detail' && Number(this.routeParams.id) === Number(id);

            try {
                await deleteItem(id);
                await this.refreshBooksFromDB();
            } catch (error) {
                console.error('Не вдалося видалити книгу з IndexedDB:', error);
                this.storageError = 'Не вдалося видалити книгу з IndexedDB. Зміни застосовано в localStorage.';
                this.books = this.books.filter(book => book.id !== id);
                saveToLocalStorage(this.books);
            }

            // Якщо видалили книгу зі сторінки її деталей — повертаємося на головну
            if (wasOnDetail) {
                navigate('/');
            }
        },

        validateTitle(inputEl) {
            if (!inputEl) return;
            inputEl.setCustomValidity(
                String(this.newBook.title).trim() ? '' : 'Будь ласка, введіть назву книги.'
            );
        },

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

        validateCurrentPage(inputEl) {
            if (!inputEl) return;
            const rawValue = String(inputEl.value).trim();

            if (!rawValue) {
                inputEl.setCustomValidity('Будь ласка, введіть поточну сторінку.');
                return;
            }

            const currentPage = Number(rawValue);
            const totalPages = Number(this.newBook.pages);
            const hasValidTotal = Number.isSafeInteger(totalPages) && totalPages > 0;
            const status = this.newBook.status;

            if (!/^[0-9]+$/.test(rawValue) || !Number.isSafeInteger(currentPage)) {
                inputEl.setCustomValidity('Введіть ціле число сторінок цифрами.');
            } else if (currentPage < 0 || (hasValidTotal && currentPage > totalPages)) {
                inputEl.setCustomValidity(
                    `Поточна сторінка повинна бути від 0 до ${hasValidTotal ? totalPages : 10000}.`
                );
            } else if (status === 'not-reading' && currentPage !== 0) {
                inputEl.setCustomValidity('Для статусу «Не почато» поточна сторінка повинна дорівнювати 0.');
            } else if (status === 'finished' && hasValidTotal && currentPage !== totalPages) {
                inputEl.setCustomValidity(
                    `Для статусу «Прочитано» поточна сторінка повинна дорівнювати загальній кількості сторінок (${totalPages}).`
                );
            } else if (status === 'reading' && hasValidTotal) {
                if (totalPages > 1 && (currentPage <= 0 || currentPage >= totalPages)) {
                    inputEl.setCustomValidity(
                        `Для статусу «Читається» поточна сторінка повинна бути від 1 до ${totalPages - 1}.`
                    );
                } else if (totalPages === 1 && currentPage !== 0) {
                    inputEl.setCustomValidity(
                        'Для книги на 1 сторінку зі статусом «Читається» поточна сторінка має бути 0.'
                    );
                } else {
                    inputEl.setCustomValidity('');
                }
            } else {
                inputEl.setCustomValidity('');
            }
        },

        blockInvalidNumberKeys(event) {
            if (['e', 'E', '+', '-', '.', ','].includes(event.key)) {
                event.preventDefault();
            }
        },

        syncNewBookCurrentPage() {
            const pages = Number(this.newBook.pages);
            const hasValidTotal = Number.isSafeInteger(pages) && pages > 0;
            const status = this.newBook.status;

            if (status === 'not-reading') {
                this.newBook.currentPage = 0;
                return;
            }

            if (status === 'finished') {
                this.newBook.currentPage = hasValidTotal ? pages : '';
                return;
            }

            if (hasValidTotal && pages === 1) {
                this.newBook.currentPage = 0;
                return;
            }

            const raw = String(this.newBook.currentPage).trim();
            if (raw === '') return;

            const current = Math.floor(Number(raw));
            if (Number.isNaN(current) || current < 1) {
                this.newBook.currentPage = '';
            } else if (hasValidTotal && current >= pages) {
                this.newBook.currentPage = pages - 1;
            }
        },

        onNewBookCurrentPageInput(inputEl) {
            if (!inputEl) return;

            if (this.isCurrentPageLocked) {
                this.syncNewBookCurrentPage();
                return;
            }

            const raw = String(inputEl.value).trim();
            if (raw === '') {
                this.newBook.currentPage = '';
                this.validateCurrentPage(inputEl);
                return;
            }

            const num = Math.floor(Number(raw));
            if (Number.isNaN(num) || num < this.currentPageMin) {
                this.newBook.currentPage = '';
                inputEl.value = '';
            } else if (num > this.currentPageMax) {
                this.newBook.currentPage = this.currentPageMax;
                inputEl.value = String(this.currentPageMax);
            } else {
                this.newBook.currentPage = num;
                inputEl.value = String(num);
            }

            this.validateCurrentPage(inputEl);
        },

        onNewBookPagesInput(inputEl) {
            this.validatePages(inputEl);
            this.syncNewBookCurrentPage();
            this.$nextTick(() => {
                this.validateCurrentPage(this.$refs.currentPageInput);
            });
        },

        onNewBookStatusChange() {
            this.syncNewBookCurrentPage();
            this.$nextTick(() => {
                this.validateCurrentPage(this.$refs.currentPageInput);
            });
        },

        initFormValidation() {
            this.validateTitle(this.$refs.titleInput);
            this.validateAuthor(this.$refs.authorInput);
            this.validatePages(this.$refs.pagesInput);
            this.validateCurrentPage(this.$refs.currentPageInput);
        },

        async handleAddBook() {
            this.initFormValidation();
            if (this.$refs.addBookForm && !this.$refs.addBookForm.reportValidity()) {
                return;
            }

            const title = String(this.newBook.title).trim();
            const author = String(this.newBook.author).trim();
            const pages = Number(this.newBook.pages);
            const currentPage = Number(this.newBook.currentPage);
            const status = this.newBook.status;
            const rating = Number(this.newBook.rating) || 5;

            const createdBook = {
                id: this.getNextId(),
                title,
                author,
                pages,
                currentPage,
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

            this.lastCreatedBook = { id: createdBook.id, title: createdBook.title };
            this.newBook.title = '';
            this.newBook.author = '';
            this.newBook.pages = '';
            this.newBook.currentPage = '';
            this.newBook.status = 'reading';
            this.newBook.rating = 5;

            this.$nextTick(() => {
                this.initFormValidation();
            });
        },

        // Шукає книги через локальний Node.js/Express API (/api/books)
        async searchBooks(query = '') {
            this.lastSearchQuery = query;
            this.searchStatus = 'Завантажуємо книги з локального сервера…';
            this.searchError = false;
            this.searchResults = [];
            this.isSearching = true;

            try {
                const url = query
                    ? `${LOCAL_BOOKS_API_URL}?${new URLSearchParams({ q: query })}`
                    : LOCAL_BOOKS_API_URL;

                const response = await fetch(url);
                if (!response.ok) {
                    throw new Error(`Local API returned ${response.status}`);
                }

                const data = await response.json();
                if (!Array.isArray(data)) {
                    throw new Error('Local API response is not an array');
                }

                if (data.length === 0) {
                    this.searchStatus = 'За цим запитом книг у локальному каталозі не знайдено.';
                    return;
                }

                this.searchResults = data.map((book) => ({
                    key: book.id,
                    title: book.title || 'Назва невідома',
                    author: book.author || 'Не вказаний',
                    year: book.year || 'Невідомий',
                    status: STATUS_LABELS[book.status] || book.status || 'Невідомий'
                }));

                this.searchStatus = query
                    ? `Знайдено книг: ${data.length}.`
                    : `Увесь локальний каталог (${data.length} книг).`;
            } catch (error) {
                console.error('Помилка запиту до локального сервера:', error);
                this.searchStatus = '';
                this.searchError = true;
            } finally {
                this.isSearching = false;
            }
        },

        handleSearchSubmit() {
            const query = this.searchQuery.trim();
            this.searchBooks(query);
        },

        retrySearch() {
            this.searchBooks(this.lastSearchQuery);
        }
    },
    async mounted() {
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

        // Ініціалізуємо SPA-маршрутизацію та підписуємося на hashchange і кліки по data-link
        if (!location.hash) {
            location.hash = '#/';
        }
        window.addEventListener('hashchange', this.handleRouteChange);
        document.addEventListener('click', this.handleDocumentLinkClick);
        this.handleRouteChange();

        const total = this.finishedPagesTotal;
        console.log(`Total pages of finished books: ${total}`);

        const days = 10;
        const pagesPerDayResult = pagesPerDay(total, days);
        console.log(`Pages to read per day over ${days} days: ${pagesPerDayResult}`);
    },
    beforeUnmount() {
        window.removeEventListener('hashchange', this.handleRouteChange);
        document.removeEventListener('click', this.handleDocumentLinkClick);
    }
}).mount('#app');