// Локальний Express-сервер для КП №14 (Варіант 9 — «Трекер прочитаних книг»).
// Роздає статичні файли клієнта та надає JSON-ендпоінти GET /api/books і GET /api/books/:id.

const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Базові заголовки безпеки (КП №15): захист від MIME-sniffing та clickjacking
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
});

// Шлях до кореня клієнтського застосунку та файлу локальних даних
const CLIENT_ROOT = path.join(__dirname, '..');
const BOOKS_FILE = path.join(__dirname, 'data', 'books.json');

// Завантажує локальний каталог книг із JSON-файлу
function readBooksCatalog() {
    const raw = fs.readFileSync(BOOKS_FILE, 'utf-8');
    return JSON.parse(raw);
}

// Роздача статичних ресурсів (CSS та JS) з того самого origin — без проблем із CORS
app.use('/css', express.static(path.join(CLIENT_ROOT, 'css')));
app.use('/js', express.static(path.join(CLIENT_ROOT, 'js')));

// Головна сторінка SPA
app.get('/', (req, res) => {
    res.sendFile(path.join(CLIENT_ROOT, 'index.html'));
});

// ============================================================================
// Ендпоінти Варіанта 9: GET /api/books та GET /api/books/:id
// ============================================================================

// GET /api/books — повертає весь локальний каталог книг як JSON.
// За наявності query-параметра ?q=... фільтрує каталог за назвою або автором.
app.get('/api/books', (req, res) => {
    try {
        const books = readBooksCatalog();
        const query = String(req.query.q || '').trim().toLowerCase();

        const result = query
            ? books.filter(
                  (book) =>
                      book.title.toLowerCase().includes(query) ||
                      book.author.toLowerCase().includes(query)
              )
            : books;

        res.status(200).json(result);
    } catch (error) {
        console.error('Помилка читання каталогу книг:', error);
        res.status(500).json({ error: 'Внутрішня помилка сервера під час читання даних' });
    }
});

// GET /api/books/:id — повертає одну книгу за id або статус 404 із JSON-повідомленням.
app.get('/api/books/:id', (req, res) => {
    try {
        const books = readBooksCatalog();
        const book = books.find((item) => String(item.id) === req.params.id);

        if (!book) {
            return res.status(404).json({ error: `Книгу з id=${req.params.id} не знайдено` });
        }

        res.status(200).json(book);
    } catch (error) {
        console.error('Помилка читання книги за id:', error);
        res.status(500).json({ error: 'Внутрішня помилка сервера під час читання даних' });
    }
});

// Обробка будь-яких інших неіснуючих API-маршрутів (повертає 404 JSON)
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API-ендпоінт не знайдено' });
});

app.listen(PORT, () => {
    console.log(`Сервер запущено на http://localhost:${PORT}`);
    console.log(`Каталог книг API: http://localhost:${PORT}/api/books`);
});