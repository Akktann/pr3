// Настройки
const API_URL = 'https://api.spaceflightnewsapi.net/v4';
const PAGE_SIZE = 12;
const STORAGE_KEY = 'spaceNewsSaved';
const TIMEOUT_MS = 15000;
const SUMMARY_LENGTH = 150;
const FALLBACK_SOURCES = ['NASA', 'SpaceNews', 'Spaceflight Now', 'NASASpaceflight'];

// Состояние приложения
const state = {
  tab: 'feed', articles: [], total: 0, offset: 0, hasMore: false,
  search: '', source: '', loading: false, error: '',
  requestId: 0, controller: null,
};

const $ = (id) => document.getElementById(id);

// Создаёт элемент с классом и текстом (без innerHTML, это безопасно)
function createEl(tag, className = '', text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

// Запрос с отменой по таймауту
async function fetchJson(url, controller = new AbortController()) {
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Сервер ответил с кодом ${response.status}.`);
    return await response.json();
  } catch (error) {
    if (timedOut) throw new Error('Сервер не ответил за 15 секунд.');
    if (error.name === 'TypeError') throw new Error('Нет соединения с интернетом или сервер недоступен.');
    if (error.name === 'SyntaxError') throw new Error('Сервер прислал непонятный ответ.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Загружает одну порцию статей
function fetchArticles(offset, controller) {
  const params = new URLSearchParams({ limit: PAGE_SIZE, offset, ordering: '-published_at' });
  if (state.search) params.set('search', state.search);
  if (state.source) params.set('news_site', state.source);
  return fetchJson(`${API_URL}/articles/?${params}`, controller);
}

// append = true: добавить к уже показанным, false: начать заново
async function loadArticles(append = false) {
  if (state.controller) state.controller.abort(); // отменяем старый запрос
  const controller = new AbortController();
  state.controller = controller;
  const id = ++state.requestId;

  if (!append) Object.assign(state, { articles: [], offset: 0, total: 0, hasMore: false });
  state.loading = true;
  state.error = '';
  if (append) renderStatus(); else render();

  try {
    const data = await fetchArticles(state.offset, controller);
    if (id !== state.requestId) return; // ответ устарел
    if (!Array.isArray(data.results)) throw new Error('Сервер прислал непонятный ответ.');

    // Пока мы читали, могли выйти новые статьи: убираем повторы
    const known = new Set(state.articles.map((a) => a.id));
    const fresh = data.results.filter((a) => !known.has(a.id));
    state.articles.push(...fresh);
    state.offset += data.results.length;
    state.total = data.count;
    state.hasMore = data.next !== null;
    state.loading = false;
    if (append && state.tab === 'feed') { renderCards(fresh); renderStatus(); }
    else render();
  } catch (error) {
    if (id !== state.requestId) return;
    state.loading = false;
    state.error = error.message;
    renderStatus();
    if (!append) render();
  }
}

function loadMore() {
  if (!state.loading) loadArticles(true);
}

// Чтение и запись в localStorage
function readSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(list) ? list.filter(Boolean) : [];
  } catch {
    return [];
  }
}

function writeSaved(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    alert('Не удалось сохранить: хранилище браузера недоступно или переполнено.');
    return false;
  }
}

function isSaved(id) {
  return readSaved().some((a) => a.id === id);
}

// Добавляет статью в «Читать позже» или убирает из списка
function toggleSaved(article, button) {
  const saved = readSaved();
  const exists = saved.some((a) => a.id === article.id);
  const next = exists ? saved.filter((a) => a.id !== article.id) : [article, ...saved];
  if (!writeSaved(next)) return;
  if (state.tab === 'saved') {
    render();
    $('tab-saved').focus(); // карточка исчезла, возвращаем фокус
  } else {
    setSaveLabel(button, !exists);
  }
}

function setSaveLabel(button, saved) {
  button.textContent = saved ? 'Убрать из сохранённых' : 'Читать позже';
  button.setAttribute('aria-pressed', String(saved));
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'дата неизвестна';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '');
}

function shorten(text = '') {
  return text.length > SUMMARY_LENGTH ? `${text.slice(0, SUMMARY_LENGTH).trimEnd()}…` : text;
}

function createPlaceholder() {
  return createEl('div', 'card-image placeholder', 'Нет изображения');
}

function createImage(article) {
  if (!article.image_url) return createPlaceholder();
  const img = createEl('img', 'card-image');
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => img.replaceWith(createPlaceholder());
  img.src = article.image_url;
  return img;
}

function createCard(article) {
  const card = createEl('article', 'card');
  const body = createEl('div', 'card-body');
  const actions = createEl('div', 'actions');

  const link = createEl('a', '', 'Читать');
  // Разрешаем только обычные веб-адреса
  if (/^https?:\/\//i.test(article.url)) link.href = article.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';

  const button = createEl('button', 'btn');
  button.type = 'button';
  setSaveLabel(button, isSaved(article.id));
  button.addEventListener('click', () => toggleSaved(article, button));

  actions.append(link, button);
  body.append(
    createEl('h2', '', article.title),
    createEl('p', 'meta', `${article.news_site}, ${formatDate(article.published_at)}`),
    createEl('p', '', shorten(article.summary)),
    actions,
  );
  card.append(createImage(article), body);
  return card;
}

function renderCards(list) {
  $('grid').append(...list.map(createCard));
}

// Счётчик, сообщения и кнопки под лентой
function renderStatus() {
  const feed = state.tab === 'feed';
  const savedCount = feed ? 0 : readSaved().length;
  const empty = feed
    ? !state.loading && !state.error && state.articles.length === 0
    : savedCount === 0;

  $('counter').textContent = !feed
    ? `Сохранено: ${savedCount}`
    : state.articles.length ? `Показано ${state.articles.length} из ${state.total}` : '';

  let message = '';
  if (empty) {
    message = feed
      ? 'Ничего не найдено. Попробуйте другое слово.'
      : 'Здесь пока пусто. Нажмите «Читать позже» на карточке в ленте.';
  } else if (feed && state.loading) {
    message = 'Загружаем новости…';
  }
  $('message').textContent = message;
  $('message').hidden = !message;

  $('error').hidden = !feed || !state.error;
  $('error-text').textContent = `Не удалось загрузить новости. ${state.error}`;
  // При ошибке догрузки повтор делает кнопка «Повторить»
  $('load-more').hidden = !feed || !state.hasMore || Boolean(state.error);
  $('load-more').textContent = state.loading ? 'Загружаем…' : 'Загрузить ещё';
}

// Полная перерисовка текущей вкладки
function render() {
  const feed = state.tab === 'feed';
  $('search-form').hidden = !feed;
  $('tab-feed').setAttribute('aria-pressed', String(feed));
  $('tab-saved').setAttribute('aria-pressed', String(!feed));
  $('grid').replaceChildren();

  if (!feed) renderCards(readSaved());
  else if (state.loading && !state.articles.length) {
    for (let i = 0; i < 6; i++) $('grid').append(createEl('div', 'card skeleton'));
  } else renderCards(state.articles);

  renderStatus();
}

// Заполняет список источников
async function loadSources() {
  let sources = FALLBACK_SOURCES;
  try {
    const data = await fetchJson(`${API_URL}/info/`);
    if (Array.isArray(data.news_sites) && data.news_sites.length) sources = data.news_sites;
  } catch {
    // Остаётся запасной список
  }
  $('source-select').append(...[...sources].sort().map((name) => new Option(name, name)));
}

// События
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  state.search = $('search-input').value.trim();
  loadArticles();
});
$('source-select').addEventListener('change', (event) => {
  state.source = event.target.value;
  state.search = $('search-input').value.trim();
  loadArticles();
});
$('load-more').addEventListener('click', loadMore);
// Повторяем то, что не получилось: первую загрузку или догрузку
$('retry').addEventListener('click', () => loadArticles(state.articles.length > 0));
$('tab-feed').addEventListener('click', () => { state.tab = 'feed'; render(); });
$('tab-saved').addEventListener('click', () => { state.tab = 'saved'; render(); });

// Старт
loadSources();
loadArticles();
