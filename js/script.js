// Обрано фреймворк Vue 3, оскільки його глобальна CDN-збірка працює напряму в браузері без додаткової трансляції JSX через Babel та дозволяє декларативно керувати списком книг, формами, статистикою і пошуком через реактивний стан.

// Базова адреса Open Library Search API.
const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';

console.log("script.js підключено"); // Повідомлення в консоль для перевірки підключення скрипта

// Функція для обчислення загальної кількості сторінок прочитаних книг
function totalReadPages(books) {
    let total = 0;

    for (const book of books) {
        if (book.finished) {
            total += book.pages; // Додаємо кількість сторінок до загальної суми, якщо книга прочитана
        } else {
            console.log(`Book "${book.title}" is not finished yet. Pages: ${book.pages}`); // Виводимо повідомлення про непрочитані книги
        }
    }

    return total;
}

const pagesPerDay = (pages, days) => Math.round(pages / days); // Функція для обчислення кількості сторінок на день

// ============================================================================
// Компонент BookRow (Варіант 9: Трекер прочитаних книг)
// Приймає дані виключно через props (id, title, author, pages, status)
// і не звертається до глобальних змінних напряму.
// Інтерактивна поведінка: клік по позначці статусу передає подію
// toggleStatus(id) батьківському компоненту, який перемикає статус книги по колу:
// «Не почато» -> «Читається» -> «Прочитано» -> «Не почато».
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
        }
    },
    emits: ['toggle-status', 'toggleStatus'],
    computed: {
        // Похідне значення: текстова назва поточного статусу українською мовою
        statusText() {
            const labels = {
                'not-reading': 'Не почато',
                'reading': 'Читається',
                'finished': 'Прочитано'
            };
            return labels[this.status] || 'Не почато';
        },
        // Похідне значення: чи прочитана книга
        isFinished() {
            return this.status === 'finished';
        }
    },
    methods: {
        // Обробник кліку по позначці статусу: сповіщає батьківський компонент через $emit
        onToggleClick() {
            this.$emit('toggle-status', this.id);
        }
    },
    template: `
        <article
            class="book-card"
            :class="{ unread: !isFinished }"
            :data-pages="pages"
        >
            <h3>{{ title }}</h3>
            <p><strong>Автор: </strong><span>{{ author }}</span></p>
            <p><strong>Сторінок: </strong><span>{{ pages }}</span></p>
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
// Батьківський застосунок Vue 3 із реактивним станом у data().
// Ручний рендер списку книг, оновлення статистики та виведення результатів
// пошуку з практикумів 7–9 замінено декларативними шаблонами та компонентом BookRow.
// ============================================================================
Vue.createApp({
    components: {
        BookRow
    },
    data() {
        return {
            // Масив об'єктів книг варіанта 9 у реактивному стані data()
            books: [
                { id: 1, title: "Book 1", author: "Іван Франко", pages: 100, finished: true, status: "finished" },
                { id: 2, title: "Book 2", author: "Іван Багряний", pages: 221, finished: false, status: "reading" },
                { id: 3, title: "Book 3", author: "Тарас Шевченко", pages: 307, finished: true, status: "finished" },
                { id: 4, title: "Book 4", author: "Валер'ян Підмогильний", pages: 438, finished: false, status: "not-reading" },
                { id: 5, title: "Book 5", author: "Михайло Коцюбинський", pages: 618, finished: true, status: "finished" }
            ],
            nextId: 6,

            // Реактивний стан форми додавання книги
            newBook: {
                title: '',
                author: '',
                pages: '',
                status: 'reading'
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
        // Загальна кількість сторінок прочитаних книг
        finishedPagesTotal() {
            return totalReadPages(this.books);
        }
    },
    methods: {
        // Метод батьківського компонента toggleStatus(id):
        // перемикає статус книги по колу: Не почато -> Читається -> Прочитано -> Не почато
        toggleStatus(id) {
            const book = this.books.find(item => item.id === id);
            if (!book) return;

            const nextStatusMap = {
                'not-reading': 'reading',
                'reading': 'finished',
                'finished': 'not-reading'
            };

            book.status = nextStatusMap[book.status] || 'not-reading';
            book.finished = book.status === 'finished';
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

        // Додає нову книгу до реактивного масиву books
        handleAddBook() {
            const title = String(this.newBook.title).trim();
            const author = String(this.newBook.author).trim();
            const pages = Number(this.newBook.pages);
            const status = this.newBook.status;

            this.books.push({
                id: this.nextId++,
                title,
                author,
                pages,
                finished: status === 'finished',
                status
            });

            // Скидаємо поля форми до початкових значень
            this.newBook.title = '';
            this.newBook.author = '';
            this.newBook.pages = '';
            this.newBook.status = 'reading';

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
    mounted() {
        const total = this.finishedPagesTotal;
        console.log(`Total pages of finished books: ${total}`);

        const days = 10;
        const pagesPerDayResult = pagesPerDay(total, days);
        console.log(`Pages to read per day over ${days} days: ${pagesPerDayResult}`);

        this.initFormValidation();
    }
}).mount('#app');