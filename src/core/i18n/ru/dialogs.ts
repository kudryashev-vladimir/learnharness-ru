/** Dialog chrome and standalone modal surfaces (delete, abort, setup, find, cheatsheet). */

export const DIALOGS: Readonly<Record<string, string>> = {
	"Choose your AI provider and paste its API key. You’ll pick your models next.": "Выберите провайдера ИИ и вставьте его API-ключ. Модели выберете следующим шагом.",
	"Close setup": "Закрыть настройку",
	"Delete session": "Удалить сессию",
	"Delete session?": "Удалить сессию?",
	"Esc to close": "Esc — закрыть",
	"Keyboard shortcuts": "Горячие клавиши",
	"Loading models…": "Загрузка моделей…",
	"Pick the model for each tier. All three are required before chats can start.": "Выберите модель для каждого уровня. Все три нужны, чтобы начать сессии.",
	"Provider": "Провайдер",
	"This permanently removes the session — its messages, background jobs, and extraction records. Everything it added to the graph stays unless you check below. This cannot be undone.": "Сессия будет удалена навсегда вместе с сообщениями, фоновыми задачами и записями извлечения. Всё, что она добавила в граф, останется, если не отметить пункт ниже. Отменить это нельзя.",
	" The working turn stops too.": " Текущий ход тоже остановится.",
};
