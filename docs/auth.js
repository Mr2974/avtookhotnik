// Sign-in for Avtookhotnik: personal accounts with email verification (Firebase Authentication)
// and closed data (Firestore, see firestore.rules). Active only when firebase-config.js sets
// window.FIREBASE_CONFIG. Passwords never touch this code's storage: Firebase keeps only salted hashes.
//
// Flow: register (accepting the user agreement, terms.html) → verification email → account created inactive
// → the admin activates it (optionally until a date) → the feed and the calculator load from Firestore.
// Payments (window.PAYMENTS from pay-config.js, the Worker in avtookhotnik-core/payments): the user pays by bank card
// on Stripe (when PAYMENTS.card is set) or in crypto on NOWPayments, and the Worker opens access for exactly one
// month by itself; the site only waits and re-checks.
// Every user, old or new, must accept the current agreement (TERMS_VERSION) before the finds open;
// the acceptance is saved in their record (terms_version, terms_accepted_at) and shown to the admin.
// The admin can also open the feed to every verified user until a date (config/access.free_until).
// Every new account gets a free trial of TRIAL_DAYS from its creation (users/{uid}.created_at, the server's time);
// the database rules (trial() in firestore.rules) check the same period.

const CONFIG = window.FIREBASE_CONFIG;
// The user agreement's version: the date in terms.html. Change both when the text changes materially,
// and everyone is asked to accept the new version.
const TERMS_VERSION = "2026-12-08";
const TRIAL_DAYS = 3;  // the same number is in firestore.rules (trial())
const PAY = window.PAYMENTS && window.PAYMENTS.url ? window.PAYMENTS : null;
const CARD = !!(PAY && PAY.card);   // bank cards (Stripe) are set up on the Worker
const payPrice = () => (PAY && PAY.price) || 10;
// Set when the user leaves for the payment page; the site then waits for the payment (up to 3 hours).
const payingSince = () => { try { return Number(sessionStorage.getItem("ah-paying")) || 0; } catch { return 0; } };
const payingMethod = () => { try { return sessionStorage.getItem("ah-paying-method") || "crypto"; } catch { return "crypto"; } };
const setPaying = (on, method) => {
  try {
    if (on) { sessionStorage.setItem("ah-paying", String(Date.now())); if (method) sessionStorage.setItem("ah-paying-method", method); }
    else { sessionStorage.removeItem("ah-paying"); sessionStorage.removeItem("ah-paying-method"); }
  } catch { /* private mode */ }
};
const paying = () => !!PAY && Date.now() - payingSince() < 3 * 3600e3;
{ // back from the payment page: ?paid=1 (NOWPayments), ?paid=card (Stripe) or ?pay=cancel
  const q = new URLSearchParams(location.search);
  if (q.has("paid") || q.has("pay")) {
    const method = q.get("paid") === "card" ? "card" : "crypto";
    if (!q.has("paid")) setPaying(false);
    else if (!paying()) setPaying(true, method);   // back in another tab: wait from now
    else try { sessionStorage.setItem("ah-paying-method", method); } catch { /* private mode */ }   // keep the start time
    q.delete("paid"); q.delete("pay");
    history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash);
  }
}
const SDK = "https://www.gstatic.com/firebasejs/10.12.2";

const TEXT = {
  ru: {
    loginTitle: "Вход", email: "Почта", password: "Пароль", password2: "Повторите пароль", login: "Войти",
    toRegister: "Создать аккаунт", toLogin: "Уже есть аккаунт? Войти", forgot: "Забыли пароль?",
    registerTitle: "Регистрация", register: "Зарегистрироваться",
    pwLen: "не короче 10 символов", pwLower: "строчная буква", pwUpper: "заглавная буква", pwDigit: "цифра",
    pwSpecial: "спецсимвол (!?#@…)", pwNoEmail: "не содержит имя из почты", pwSame: "пароли совпадают",
    resetTitle: "Сброс пароля", resetText: "Пришлём на почту ссылку, чтобы задать новый пароль.", resetSend: "Отправить ссылку",
    resetDone: "Готово. Проверьте почту {email} (и папку «Спам»).", back: "Назад ко входу",
    verifyTitle: "Подтвердите почту", verifyText: "Мы отправили письмо на {email}. Откройте его, нажмите ссылку, затем вернитесь сюда. Письма нет — проверьте «Спам».",
    verifyDone: "Я подтвердил", verifyResend: "Отправить письмо ещё раз", verifySent: "Письмо отправлено ещё раз.",
    verifyNotYet: "Почта ещё не подтверждена. Нажмите ссылку в письме.",
    pendingTitle: "Аккаунт ждёт активации", pendingText: "Аккаунт {email} создан. Доступ к находкам откроется после активации — напишите владельцу сервиса.",
    expiredTitle: "Доступ закончился", expiredText: "Доступ для {email} действовал до {date}. Чтобы продлить, напишите владельцу сервиса.",
    checkAgain: "Проверить снова", logout: "Выйти", checking: "Проверяю доступ…", users: "Пользователи",
    adminTitle: "Пользователи", adminHint: "Доступ закрывается сам, когда кончается пробный период или оплаченный месяц, — дальше только по оплате. Вручную: галочка «Доступ» и дата «До» (пусто — без срока) или «Удалить».",
    colState: "Статус", stAdmin: "админ", stForever: "открыт без срока", stOpen: "открыт до {date}", stTrial: "пробный до {date}", stEnded: "закрыт — доступ кончился {date}", stTrialEnded: "закрыт — пробный кончился {date}", stNoTrial: "закрыт — без пробного (почта удалялась)", stClosed: "закрыт", delBtn: "Удалить", delConfirm: "Удалить {email}?\n\nУдалятся аккаунт, вход и доступ. Платежи останутся в истории. Если человек зарегистрируется снова с этой почтой, бесплатных 3 дней не будет — только оплата.", delDone: "удалён", delNoLogin: "запись удалена, вход пока нет — запустите заново «Оплата — развернуть сервер платежей»", freeOn: "Сейчас всем открыт бесплатный доступ до {date}: пробный период и оплата не действуют. Очистите дату и сохраните, чтобы доступ снова был только по оплате.",
    colEmail: "Почта", colCreated: "Создан", colActive: "Доступ", colUntil: "До", save: "Сохранить", saved: "Сохранено",
    freeTitle: "Бесплатный доступ для всех", freeHint: "Пока дата не прошла, все, кто подтвердил почту, видят находки без активации. Пусто — выключено.", freeUntil: "до",
    errInvalidEmail: "Неверный формат почты.", errInUse: "Аккаунт с этой почтой уже есть — войдите или сбросьте пароль.",
    errWeak: "Пароль слишком простой — выполните все требования.", errCreds: "Неверная почта или пароль.",
    errMany: "Слишком много попыток. Подождите несколько минут.", errNetwork: "Нет связи. Проверьте интернет.",
    errMismatch: "Пароли не совпадают.", errOther: "Не получилось ({code}).", errSetup: "Вход временно недоступен.",
    termsAccept1: "Я принимаю", termsLinkAcc: "пользовательское соглашение", termsAccept2: " и подтверждаю, что мне есть 18 лет",
    termsNote: "Главное: сервис не обещает и не гарантирует прибыль. Цены и прибыль — автоматические оценки. Решения о покупке вы принимаете сами и проверяете машину лично.",
    errTerms: "Чтобы продолжить, примите пользовательское соглашение.", termsTitle: "Пользовательское соглашение",
    termsGateText: "Чтобы открыть находки, прочитайте и примите пользовательское соглашение.", termsContinue: "Принять и продолжить",
    termsFooter: "Пользовательское соглашение", colTerms: "Соглашение", termsOld: "старая версия",
    payTextCard: "Банковской картой (Visa, Mastercard, Apple Pay, Google Pay) через Stripe или криптовалютой через NOWPayments (USDT, BTC, ETH, TON и другие). Доступ откроется автоматически сразу после оплаты и будет действовать ровно 1 месяц.", payCardBtn: "Оплатить картой — {price} $", payCryptoBtn: "Криптовалютой — {price} $", payWaitCardText: "Оплата картой обычно подтверждается за несколько секунд — доступ откроется сам. Страницу можно не обновлять.", st_cardWaiting: "ждём оплату картой", payCardShort: "карта", payHow: "Чем оплатить:", payCardSmall: "Картой", payCryptoSmall: "Криптой",
    payTitle: "Доступ на 1 месяц — {price} $", pendingPayTitle: "Осталось оплатить доступ", payText: "Оплата криптовалютой через NOWPayments: USDT, BTC, ETH, TON, LTC и другие монеты. Доступ откроется автоматически, как только сеть подтвердит платёж, и будет действовать ровно 1 месяц.", payBtn: "Оплатить {price} $", payRenew: "Продлить", payRenewNote: "Если доступ ещё действует, новый месяц добавится к его концу.", payUntil: "доступ до {date}", pendingPayText: "Аккаунт {email} создан. Оплатите доступ — находки откроются автоматически.", expiredPayText: "Доступ для {email} закончился {date}. Продлите его ещё на месяц.", payWaitTitle: "Проверяем оплату", payWaitText: "Как только сеть подтвердит платёж, доступ откроется сам — обычно за 1–30 минут. Страницу можно не обновлять.", payStatus: "Статус: {s}", st_none: "платёж ещё не найден", st_waiting: "ждём перевод", st_confirming: "перевод получен, ждём подтверждений сети", st_confirmed: "оплата подтверждена", st_sending: "оплата подтверждена", st_finished: "оплата подтверждена", st_partially_paid: "оплачено не полностью — напишите владельцу сервиса", st_expired: "счёт истёк — оплатите заново", st_failed: "платёж не прошёл — оплатите заново", st_refunded: "платёж возвращён", payCheck: "Проверить сейчас", payAgain: "Оплатить заново", payErr: "Не удалось открыть оплату. Попробуйте ещё раз через минуту.", payOpening: "Открываю страницу оплаты…", colPaid: "Оплата", paymentsTitle: "Платежи", colStatus: "Статус", colAmount: "Сумма", colDate: "Дата", paymentsEmpty: "Платежей пока нет.", trialUntil: "пробный период до {date}", trialPay: "Оплатить", trialPayNote: "Оплаченный месяц начнётся с момента оплаты.", trialEndTitle: "Пробный период закончился", trialEndText: "3 бесплатных дня для {email} закончились {date}. Чтобы продолжить, напишите владельцу сервиса.", trialEndPayText: "3 бесплатных дня для {email} закончились {date}. Оплатите доступ — находки откроются автоматически, сразу после подтверждения платежа.", colTrial: "Пробный до", adminSelf: "админ (без срока)", adminTrialHint: "Каждый новый аккаунт получает 3 дня бесплатно с момента регистрации.",
  },
  en: {
    loginTitle: "Sign in", email: "Email", password: "Password", password2: "Repeat password", login: "Sign in",
    toRegister: "Create an account", toLogin: "Have an account? Sign in", forgot: "Forgot password?",
    registerTitle: "Create an account", register: "Create account",
    pwLen: "at least 10 characters", pwLower: "a lowercase letter", pwUpper: "an uppercase letter", pwDigit: "a digit",
    pwSpecial: "a special character (!?#@…)", pwNoEmail: "does not contain your email name", pwSame: "passwords match",
    resetTitle: "Reset password", resetText: "We'll email you a link to set a new password.", resetSend: "Send link",
    resetDone: "Done. Check {email} (and the spam folder).", back: "Back to sign in",
    verifyTitle: "Verify your email", verifyText: "We sent an email to {email}. Open it, click the link, then come back here. No email? Check spam.",
    verifyDone: "I've verified it", verifyResend: "Send the email again", verifySent: "Email sent again.",
    verifyNotYet: "The email is not verified yet. Click the link in the email.",
    pendingTitle: "Your account is waiting for activation", pendingText: "The account {email} is created. Access to the finds opens once it is activated — contact the service owner.",
    expiredTitle: "Access has ended", expiredText: "Access for {email} was valid until {date}. Contact the service owner to extend it.",
    checkAgain: "Check again", logout: "Sign out", checking: "Checking access…", users: "Users",
    adminTitle: "Users", adminHint: "Access closes by itself when the trial or the paid month ends; after that, only payment opens it. By hand: the \"Access\" box and the \"Until\" date (empty = no end), or \"Delete\".",
    colState: "Status", stAdmin: "admin", stForever: "open, no end", stOpen: "open until {date}", stTrial: "trial until {date}", stEnded: "closed — access ended {date}", stTrialEnded: "closed — trial ended {date}", stNoTrial: "closed — no trial (email was deleted)", stClosed: "closed", delBtn: "Delete", delConfirm: "Delete {email}?\n\nThe account, sign-in and access are deleted. Payments stay in the history. If the person registers again with this email, there are no free 3 days — payment only.", delDone: "deleted", delNoLogin: "record deleted, sign-in not yet — run \"Оплата — развернуть сервер платежей\" again", freeOn: "Free access is open to everyone until {date}: the trial and payment do not apply. Clear the date and save to make access paid-only again.",
    colEmail: "Email", colCreated: "Created", colActive: "Access", colUntil: "Until", save: "Save", saved: "Saved",
    freeTitle: "Free access for everyone", freeHint: "Until this date, everyone with a verified email sees the finds without activation. Empty = off.", freeUntil: "until",
    errInvalidEmail: "Invalid email format.", errInUse: "An account with this email exists — sign in or reset the password.",
    errWeak: "The password is too simple — meet all the requirements.", errCreds: "Wrong email or password.",
    errMany: "Too many attempts. Wait a few minutes.", errNetwork: "No connection. Check the internet.",
    errMismatch: "Passwords do not match.", errOther: "Something went wrong ({code}).", errSetup: "Sign-in is temporarily unavailable.",
    termsAccept1: "I accept the", termsLinkAcc: "user agreement", termsAccept2: " and confirm I am 18 or older",
    termsNote: "Key point: the service does not promise or guarantee any profit. Prices and profits are automatic estimates. You make buying decisions yourself and check every car in person.",
    errTerms: "To continue, accept the user agreement.", termsTitle: "User agreement",
    termsGateText: "To open the finds, read and accept the user agreement.", termsContinue: "Accept and continue",
    termsFooter: "User agreement", colTerms: "Agreement", termsOld: "old version",
    payTextCard: "By bank card (Visa, Mastercard, Apple Pay, Google Pay) via Stripe or in crypto via NOWPayments (USDT, BTC, ETH, TON and others). Access opens automatically right after the payment and lasts exactly 1 month.", payCardBtn: "Pay by card — {price} $", payCryptoBtn: "In crypto — {price} $", payWaitCardText: "A card payment is usually confirmed within seconds — access opens by itself. No need to reload the page.", st_cardWaiting: "waiting for the card payment", payCardShort: "card", payHow: "Pay with:", payCardSmall: "Card", payCryptoSmall: "Crypto",
    payTitle: "1 month of access — {price} $", pendingPayTitle: "One step left: pay for access", payText: "Pay in crypto via NOWPayments: USDT, BTC, ETH, TON, LTC and other coins. Access opens automatically as soon as the network confirms the payment and lasts exactly 1 month.", payBtn: "Pay {price} $", payRenew: "Renew", payRenewNote: "If your access is still running, the new month is added to its end.", payUntil: "access until {date}", pendingPayText: "The account {email} is created. Pay for access and the finds open automatically.", expiredPayText: "Access for {email} ended on {date}. Renew it for another month.", payWaitTitle: "Checking the payment", payWaitText: "As soon as the network confirms the payment, access opens by itself — usually within 1–30 minutes. No need to reload the page.", payStatus: "Status: {s}", st_none: "payment not found yet", st_waiting: "waiting for the transfer", st_confirming: "transfer received, waiting for network confirmations", st_confirmed: "payment confirmed", st_sending: "payment confirmed", st_finished: "payment confirmed", st_partially_paid: "paid only in part — contact the service owner", st_expired: "the invoice expired — pay again", st_failed: "the payment failed — pay again", st_refunded: "the payment was refunded", payCheck: "Check now", payAgain: "Pay again", payErr: "Could not open the payment. Try again in a minute.", payOpening: "Opening the payment page…", colPaid: "Paid", paymentsTitle: "Payments", colStatus: "Status", colAmount: "Amount", colDate: "Date", paymentsEmpty: "No payments yet.", trialUntil: "free trial until {date}", trialPay: "Pay", trialPayNote: "The paid month starts when you pay.", trialEndTitle: "Your free trial has ended", trialEndText: "The 3 free days for {email} ended on {date}. To continue, contact the service owner.", trialEndPayText: "The 3 free days for {email} ended on {date}. Pay for access and the finds open automatically as soon as the payment is confirmed.", colTrial: "Trial until", adminSelf: "admin (no limit)", adminTrialHint: "Every new account gets 3 free days from registration.",
  },
  uk: {
    loginTitle: "Вхід", email: "Пошта", password: "Пароль", password2: "Повторіть пароль", login: "Увійти",
    toRegister: "Створити акаунт", toLogin: "Вже є акаунт? Увійти", forgot: "Забули пароль?",
    registerTitle: "Реєстрація", register: "Зареєструватися",
    pwLen: "щонайменше 10 символів", pwLower: "мала літера", pwUpper: "велика літера", pwDigit: "цифра",
    pwSpecial: "спецсимвол (!?#@…)", pwNoEmail: "не містить ім’я з пошти", pwSame: "паролі збігаються",
    resetTitle: "Скидання пароля", resetText: "Надішлемо на пошту посилання, щоб задати новий пароль.", resetSend: "Надіслати посилання",
    resetDone: "Готово. Перевірте пошту {email} (і папку «Спам»).", back: "Назад до входу",
    verifyTitle: "Підтвердіть пошту", verifyText: "Ми надіслали лист на {email}. Відкрийте його, натисніть посилання й поверніться сюди. Листа немає — перевірте «Спам».",
    verifyDone: "Я підтвердив", verifyResend: "Надіслати лист ще раз", verifySent: "Лист надіслано ще раз.",
    verifyNotYet: "Пошту ще не підтверджено. Натисніть посилання в листі.",
    pendingTitle: "Акаунт чекає на активацію", pendingText: "Акаунт {email} створено. Доступ до знахідок відкриється після активації — напишіть власнику сервісу.",
    expiredTitle: "Доступ закінчився", expiredText: "Доступ для {email} діяв до {date}. Щоб продовжити, напишіть власнику сервісу.",
    checkAgain: "Перевірити ще раз", logout: "Вийти", checking: "Перевіряю доступ…", users: "Користувачі",
    adminTitle: "Користувачі", adminHint: "Доступ закривається сам, коли закінчується пробний період або оплачений місяць, — далі лише за оплатою. Вручну: позначка «Доступ» і дата «До» (порожньо — без строку) або «Видалити».",
    colState: "Статус", stAdmin: "адмін", stForever: "відкрито без строку", stOpen: "відкрито до {date}", stTrial: "пробний до {date}", stEnded: "закрито — доступ скінчився {date}", stTrialEnded: "закрито — пробний скінчився {date}", stNoTrial: "закрито — без пробного (пошту видаляли)", stClosed: "закрито", delBtn: "Видалити", delConfirm: "Видалити {email}?\n\nВидаляться акаунт, вхід і доступ. Платежі залишаться в історії. Якщо людина зареєструється знову з цією поштою, безкоштовних 3 днів не буде — лише оплата.", delDone: "видалено", delNoLogin: "запис видалено, вхід ще ні — запустіть знову «Оплата — развернуть сервер платежей»", freeOn: "Зараз усім відкрито безкоштовний доступ до {date}: пробний період і оплата не діють. Очистіть дату й збережіть, щоб доступ знову був лише за оплатою.",
    colEmail: "Пошта", colCreated: "Створено", colActive: "Доступ", colUntil: "До", save: "Зберегти", saved: "Збережено",
    freeTitle: "Безкоштовний доступ для всіх", freeHint: "Поки дата не минула, усі, хто підтвердив пошту, бачать знахідки без активації. Порожньо — вимкнено.", freeUntil: "до",
    errInvalidEmail: "Невірний формат пошти.", errInUse: "Акаунт з цією поштою вже є — увійдіть або скиньте пароль.",
    errWeak: "Пароль занадто простий — виконайте всі вимоги.", errCreds: "Невірна пошта або пароль.",
    errMany: "Забагато спроб. Зачекайте кілька хвилин.", errNetwork: "Немає зв’язку. Перевірте інтернет.",
    errMismatch: "Паролі не збігаються.", errOther: "Не вдалося ({code}).", errSetup: "Вхід тимчасово недоступний.",
    termsAccept1: "Я приймаю", termsLinkAcc: "угоду користувача", termsAccept2: " і підтверджую, що мені є 18 років",
    termsNote: "Головне: сервіс не обіцяє й не гарантує прибуток. Ціни й прибуток — автоматичні оцінки. Рішення про купівлю ви ухвалюєте самі й перевіряєте авто особисто.",
    errTerms: "Щоб продовжити, прийміть угоду користувача.", termsTitle: "Угода користувача",
    termsGateText: "Щоб відкрити знахідки, прочитайте й прийміть угоду користувача.", termsContinue: "Прийняти й продовжити",
    termsFooter: "Угода користувача", colTerms: "Угода", termsOld: "стара версія",
    payTextCard: "Банківською карткою (Visa, Mastercard, Apple Pay, Google Pay) через Stripe або криптовалютою через NOWPayments (USDT, BTC, ETH, TON та інші). Доступ відкриється автоматично одразу після оплати й діятиме рівно 1 місяць.", payCardBtn: "Оплатити карткою — {price} $", payCryptoBtn: "Криптовалютою — {price} $", payWaitCardText: "Оплата карткою зазвичай підтверджується за кілька секунд — доступ відкриється сам. Сторінку можна не оновлювати.", st_cardWaiting: "чекаємо оплату карткою", payCardShort: "картка", payHow: "Чим оплатити:", payCardSmall: "Карткою", payCryptoSmall: "Криптою",
    payTitle: "Доступ на 1 місяць — {price} $", pendingPayTitle: "Залишилося оплатити доступ", payText: "Оплата криптовалютою через NOWPayments: USDT, BTC, ETH, TON, LTC та інші монети. Доступ відкриється автоматично, щойно мережа підтвердить платіж, і діятиме рівно 1 місяць.", payBtn: "Оплатити {price} $", payRenew: "Продовжити", payRenewNote: "Якщо доступ ще діє, новий місяць додасться до його кінця.", payUntil: "доступ до {date}", pendingPayText: "Акаунт {email} створено. Оплатіть доступ — знахідки відкриються автоматично.", expiredPayText: "Доступ для {email} закінчився {date}. Продовжте його ще на місяць.", payWaitTitle: "Перевіряємо оплату", payWaitText: "Щойно мережа підтвердить платіж, доступ відкриється сам — зазвичай за 1–30 хвилин. Сторінку можна не оновлювати.", payStatus: "Статус: {s}", st_none: "платіж ще не знайдено", st_waiting: "чекаємо переказ", st_confirming: "переказ отримано, чекаємо підтверджень мережі", st_confirmed: "оплату підтверджено", st_sending: "оплату підтверджено", st_finished: "оплату підтверджено", st_partially_paid: "оплачено не повністю — напишіть власнику сервісу", st_expired: "рахунок минув — оплатіть заново", st_failed: "платіж не пройшов — оплатіть заново", st_refunded: "платіж повернуто", payCheck: "Перевірити зараз", payAgain: "Оплатити заново", payErr: "Не вдалося відкрити оплату. Спробуйте ще раз за хвилину.", payOpening: "Відкриваю сторінку оплати…", colPaid: "Оплата", paymentsTitle: "Платежі", colStatus: "Статус", colAmount: "Сума", colDate: "Дата", paymentsEmpty: "Платежів поки немає.", trialUntil: "пробний період до {date}", trialPay: "Оплатити", trialPayNote: "Оплачений місяць почнеться з моменту оплати.", trialEndTitle: "Пробний період закінчився", trialEndText: "3 безкоштовні дні для {email} закінчилися {date}. Щоб продовжити, напишіть власнику сервісу.", trialEndPayText: "3 безкоштовні дні для {email} закінчилися {date}. Оплатіть доступ — знахідки відкриються автоматично, щойно платіж підтвердиться.", colTrial: "Пробний до", adminSelf: "адмін (без строку)", adminTrialHint: "Кожен новий акаунт отримує 3 дні безкоштовно з моменту реєстрації.",
  },
  cs: {
    loginTitle: "Přihlášení", email: "E-mail", password: "Heslo", password2: "Heslo znovu", login: "Přihlásit se",
    toRegister: "Vytvořit účet", toLogin: "Máte účet? Přihlaste se", forgot: "Zapomenuté heslo?",
    registerTitle: "Registrace", register: "Zaregistrovat se",
    pwLen: "aspoň 10 znaků", pwLower: "malé písmeno", pwUpper: "velké písmeno", pwDigit: "číslice",
    pwSpecial: "speciální znak (!?#@…)", pwNoEmail: "neobsahuje jméno z e-mailu", pwSame: "hesla se shodují",
    resetTitle: "Obnovení hesla", resetText: "Pošleme vám odkaz pro nastavení nového hesla.", resetSend: "Poslat odkaz",
    resetDone: "Hotovo. Zkontrolujte {email} (i složku Spam).", back: "Zpět na přihlášení",
    verifyTitle: "Potvrďte e-mail", verifyText: "Poslali jsme e-mail na {email}. Otevřete ho, klikněte na odkaz a vraťte se sem. Nepřišel? Zkontrolujte spam.",
    verifyDone: "Potvrdil jsem", verifyResend: "Poslat e-mail znovu", verifySent: "E-mail odeslán znovu.",
    verifyNotYet: "E-mail zatím není potvrzený. Klikněte na odkaz v e-mailu.",
    pendingTitle: "Účet čeká na aktivaci", pendingText: "Účet {email} je vytvořený. Přístup k nálezům se otevře po aktivaci — napište provozovateli služby.",
    expiredTitle: "Přístup skončil", expiredText: "Přístup pro {email} platil do {date}. Pro prodloužení napište provozovateli služby.",
    checkAgain: "Zkontrolovat znovu", logout: "Odhlásit se", checking: "Ověřuji přístup…", users: "Uživatelé",
    adminTitle: "Uživatelé", adminHint: "Přístup se zavře sám, když skončí zkušební doba nebo zaplacený měsíc — dál jen po zaplacení. Ručně: zaškrtnutí „Přístup“ a datum „Do“ (prázdné = bez omezení), nebo „Smazat“.",
    colState: "Stav", stAdmin: "admin", stForever: "otevřeno bez omezení", stOpen: "otevřeno do {date}", stTrial: "zkušební do {date}", stEnded: "zavřeno — přístup skončil {date}", stTrialEnded: "zavřeno — zkušební doba skončila {date}", stNoTrial: "zavřeno — bez zkušební doby (e-mail byl smazán)", stClosed: "zavřeno", delBtn: "Smazat", delConfirm: "Smazat {email}?\n\nSmaže se účet, přihlášení i přístup. Platby zůstanou v historii. Pokud se člověk s tímto e-mailem zaregistruje znovu, 3 dny zdarma nedostane — jen placený přístup.", delDone: "smazáno", delNoLogin: "záznam smazán, přihlášení zatím ne — spusťte znovu „Оплата — развернуть сервер платежей“", freeOn: "Teď je přístup zdarma otevřený všem do {date}: zkušební doba ani platba neplatí. Vymažte datum a uložte, aby byl přístup zase jen placený.",
    colEmail: "E-mail", colCreated: "Vytvořen", colActive: "Přístup", colUntil: "Do", save: "Uložit", saved: "Uloženo",
    freeTitle: "Přístup zdarma pro všechny", freeHint: "Do tohoto data vidí nálezy každý s ověřeným e-mailem i bez aktivace. Prázdné = vypnuto.", freeUntil: "do",
    errInvalidEmail: "Neplatný formát e-mailu.", errInUse: "Účet s tímto e-mailem už existuje — přihlaste se nebo obnovte heslo.",
    errWeak: "Heslo je příliš jednoduché — splňte všechny požadavky.", errCreds: "Nesprávný e-mail nebo heslo.",
    errMany: "Příliš mnoho pokusů. Počkejte pár minut.", errNetwork: "Bez připojení. Zkontrolujte internet.",
    errMismatch: "Hesla se neshodují.", errOther: "Nepodařilo se ({code}).", errSetup: "Přihlášení je dočasně nedostupné.",
    termsAccept1: "Přijímám", termsLinkAcc: "uživatelskou smlouvu", termsAccept2: " a potvrzuji, že mi je 18 let nebo více",
    termsNote: "Hlavní bod: služba neslibuje ani nezaručuje žádný zisk. Ceny a zisky jsou automatické odhady. O koupi rozhodujete sami a každé auto si prověříte osobně.",
    errTerms: "Pro pokračování přijměte uživatelskou smlouvu.", termsTitle: "Uživatelská smlouva",
    termsGateText: "Pro zobrazení nálezů si přečtěte a přijměte uživatelskou smlouvu.", termsContinue: "Přijmout a pokračovat",
    termsFooter: "Uživatelská smlouva", colTerms: "Smlouva", termsOld: "starší verze",
    payTextCard: "Platební kartou (Visa, Mastercard, Apple Pay, Google Pay) přes Stripe nebo kryptoměnou přes NOWPayments (USDT, BTC, ETH, TON a další). Přístup se otevře automaticky hned po zaplacení a platí přesně 1 měsíc.", payCardBtn: "Zaplatit kartou — {price} $", payCryptoBtn: "Kryptoměnou — {price} $", payWaitCardText: "Platba kartou se obvykle potvrdí během několika sekund — přístup se otevře sám. Stránku není třeba obnovovat.", st_cardWaiting: "čekáme na platbu kartou", payCardShort: "karta", payHow: "Zaplatit:", payCardSmall: "Kartou", payCryptoSmall: "Kryptoměnou",
    payTitle: "Přístup na 1 měsíc — {price} $", pendingPayTitle: "Zbývá zaplatit přístup", payText: "Platba kryptoměnou přes NOWPayments: USDT, BTC, ETH, TON, LTC a další mince. Přístup se otevře automaticky, jakmile síť platbu potvrdí, a platí přesně 1 měsíc.", payBtn: "Zaplatit {price} $", payRenew: "Prodloužit", payRenewNote: "Pokud přístup ještě platí, nový měsíc se přidá na jeho konec.", payUntil: "přístup do {date}", pendingPayText: "Účet {email} je vytvořený. Zaplaťte přístup a nálezy se otevřou automaticky.", expiredPayText: "Přístup pro {email} skončil {date}. Prodlužte ho o další měsíc.", payWaitTitle: "Ověřujeme platbu", payWaitText: "Jakmile síť platbu potvrdí, přístup se otevře sám — obvykle do 1–30 minut. Stránku není třeba obnovovat.", payStatus: "Stav: {s}", st_none: "platba zatím nenalezena", st_waiting: "čekáme na převod", st_confirming: "převod přijat, čekáme na potvrzení sítě", st_confirmed: "platba potvrzena", st_sending: "platba potvrzena", st_finished: "platba potvrzena", st_partially_paid: "zaplaceno jen částečně — napište provozovateli", st_expired: "faktura vypršela — zaplaťte znovu", st_failed: "platba neprošla — zaplaťte znovu", st_refunded: "platba vrácena", payCheck: "Zkontrolovat teď", payAgain: "Zaplatit znovu", payErr: "Platbu se nepodařilo otevřít. Zkuste to za minutu znovu.", payOpening: "Otevírám platební stránku…", colPaid: "Platba", paymentsTitle: "Platby", colStatus: "Stav", colAmount: "Částka", colDate: "Datum", paymentsEmpty: "Zatím žádné platby.", trialUntil: "zkušební doba do {date}", trialPay: "Zaplatit", trialPayNote: "Zaplacený měsíc začne okamžikem platby.", trialEndTitle: "Zkušební doba skončila", trialEndText: "3 dny zdarma pro {email} skončily {date}. Pro pokračování napište provozovateli služby.", trialEndPayText: "3 dny zdarma pro {email} skončily {date}. Zaplaťte přístup a nálezy se otevřou automaticky, jakmile se platba potvrdí.", colTrial: "Zkušební do", adminSelf: "admin (bez omezení)", adminTrialHint: "Každý nový účet dostane 3 dny zdarma od registrace.",
  },
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lang = () => (TEXT[document.documentElement.lang] ? document.documentElement.lang : "ru");
// SHA-256 of the lowercased email, hex: the id of its trial_used record (the same in firestore.rules and the Worker).
const emailKey = async (email) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(email).trim().toLowerCase())))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
const t = (k, vars) => {
  let s = (TEXT[lang()] || TEXT.ru)[k] ?? TEXT.ru[k] ?? k;
  for (const [a, b] of Object.entries(vars || {})) s = s.replace("{" + a + "}", b);
  return s;
};

// Acceptance given on this device (the registration checkbox), kept until the account record can store it:
// the record is created only after the email is verified.
const termsKey = (email) => "ah-terms:" + String(email || "").trim().toLowerCase();
const termsLocal = (email) => { try { return localStorage.getItem(termsKey(email)) === TERMS_VERSION; } catch { return false; } };
const termsRemember = (email) => { try { localStorage.setItem(termsKey(email), TERMS_VERSION); } catch { /* private mode */ } };

// ---- the site's data, kept in the browser (IndexedDB) by version: a visit with nothing new downloads nothing
const idb = (() => {
  let opening = null;
  const open = () => opening || (opening = new Promise((res, rej) => {
    const r = indexedDB.open("avtookhotnik", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("packs");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction("packs", mode), req = fn(tx.objectStore("packs"));
      tx.oncomplete = () => res(req.result); tx.onerror = tx.onabort = () => rej(tx.error);
    });
  };
  return {   // private mode or an old browser: no cache, everything still works
    get: (k) => run("readonly", (st) => st.get(k)).catch(() => null),
    put: (k, v) => run("readwrite", (st) => st.put(v, k)).catch(() => {}),
    clear: () => run("readwrite", (st) => st.clear()).catch(() => {}),
  };
})();
const canUnzip = typeof DecompressionStream === "function";
const unzip = async (bytes) => JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
const DATA_URL = PAY && PAY.data ? PAY.url : "";   // the payment Worker serves the data (Cloudflare KV)

// Password requirements, also enforced by Firebase (Authentication → Settings → Password policy).
function passwordChecks(pw, email, pw2) {
  const name = String(email || "").split("@")[0].toLowerCase();
  return [
    ["pwLen", pw.length >= 10], ["pwLower", /[a-zа-яё]/.test(pw)], ["pwUpper", /[A-ZА-ЯЁ]/.test(pw)],
    ["pwDigit", /\d/.test(pw)], ["pwSpecial", /[^A-Za-zА-Яа-яЁё0-9]/.test(pw)],
    ["pwNoEmail", !name || name.length < 3 || !pw.toLowerCase().includes(name)],
    ...(pw2 === undefined ? [] : [["pwSame", pw.length > 0 && pw === pw2]]),
  ];
}

function errorText(e) {
  const code = (e && e.code) || String(e);
  const map = {
    "auth/invalid-email": "errInvalidEmail", "auth/email-already-in-use": "errInUse",
    "auth/weak-password": "errWeak", "auth/password-does-not-meet-requirements": "errWeak",
    "auth/invalid-credential": "errCreds", "auth/wrong-password": "errCreds", "auth/user-not-found": "errCreds",
    "auth/invalid-login-credentials": "errCreds", "auth/too-many-requests": "errMany",
    "auth/network-request-failed": "errNetwork",
  };
  return map[code] ? t(map[code]) : t("errOther", { code });
}

async function main() {
  if (!CONFIG) return;
  const box = $("auth");
  box.hidden = false;
  box.innerHTML = `<div class="auth-card"><p>${esc(t("checking"))}</p></div>`;

  let A, F;
  try {
    const [app, auth, fs] = await Promise.all([
      import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
    ]);
    const fb = app.initializeApp(CONFIG);
    A = { ...auth, auth: auth.getAuth(fb) };
    F = { ...fs, db: fs.getFirestore(fb) };
  } catch (e) {
    box.innerHTML = `<div class="auth-card"><p class="auth-err">${esc(t("errSetup"))}</p></div>`;
    console.error(e);
    return;
  }

  let screen = "login", note = "", noteOk = false, form = {}, current = null, admin = false, granted = false;
  let myUntil = null, myTrial = null, payStatus = "", payMethod = payingMethod(), payMenu = false, payTimer = null, endTimer = null;

  const getJson = async (path) => {
    const snap = await F.getDoc(F.doc(F.db, ...path.split("/")));
    return snap.exists() ? JSON.parse(snap.data().json) : null;
  };
  // Germany and auctions: data/<name> holds the stats and the number of parts, data/<name>_<i> the items.
  const getList = async (name, key) => {
    const head = await getJson(`data/${name}`);
    if (!head) return null;
    const parts = await Promise.all([...Array(head.chunks || 0).keys()].map((i) => getJson(`data/${name}_${i}`)));
    return { stats: head.stats, [key]: parts.flat().filter(Boolean) };
  };
  // The data comes as packs: one gzip-compressed JSON each — "feed" (meta, deals, Germany, auctions) and "market"
  // (the calculator). First from the payment Worker (Cloudflare: costs no Firebase quota), then from the same pack in
  // Firestore, and only then from the separate documents (an older bot). The browser keeps the last pack by version
  // and asks with ?v=: when nothing changed, the Worker answers 204 and nothing is downloaded.
  const PACK_DOC = { feed: ["data", "feed_pack"], market: ["market", "_pack"] };
  const packs = {};             // name -> { v, data } in memory
  const ticketKey = () => "ah-ticket:" + (current ? current.uid : "");
  const ticketGet = () => { try { return localStorage.getItem(ticketKey()) || ""; } catch { return ""; } };
  const ticketSet = (v) => { try { localStorage.setItem(ticketKey(), v); } catch { /* private mode */ } };
  const keep = (name, v, bytes, data) => {
    if (!granted) return { v, data };   // signed out meanwhile: nothing stays in the browser
    packs[name] = { v, data }; idb.put(name, { v, bytes }); return packs[name];
  };
  async function cachedPack(name) {
    if (packs[name]) return packs[name];
    const rec = await idb.get(name);
    if (!rec || !rec.v || !rec.bytes) return null;
    try { return (packs[name] = { v: rec.v, data: await unzip(rec.bytes) }); } catch { return null; }
  }
  async function packFromWorker(name, cached) {
    const headers = { authorization: "Bearer " + await current.getIdToken() };
    const tk = ticketGet(); if (tk) headers["x-ah-ticket"] = tk;
    const r = await fetch(`${DATA_URL}/data/${name}${cached ? "?v=" + encodeURIComponent(cached.v) : ""}`, { headers, cache: "no-store" });
    if (r.status === 204 && cached) return cached;
    if (r.status !== 200) throw new Error("data " + r.status);
    const t2 = r.headers.get("x-ah-ticket"); if (t2) ticketSet(t2);
    const bytes = new Uint8Array(await r.arrayBuffer());
    const data = await unzip(bytes);
    return keep(name, data.v || r.headers.get("x-ah-version") || "", bytes, data);
  }
  async function packFromFirestore(name, cached) {
    const [coll, doc] = PACK_DOC[name];
    const head = await getJson(`${coll}/${doc}`);
    if (!head || !head.n) return null;
    if (cached && cached.v === head.v) return cached;
    const snaps = await Promise.all([...Array(head.n).keys()].map((i) => F.getDoc(F.doc(F.db, coll, `${doc}_${i}`))));
    if (snaps.some((x) => !x.exists() || x.data().v !== head.v)) return null;
    const parts = snaps.map((x) => x.data().b.toUint8Array());
    const bytes = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    parts.reduce((at, x) => (bytes.set(x, at), at + x.length), 0);
    const data = await unzip(bytes);
    return keep(name, data.v || head.v, bytes, data);
  }
  const loading = {};
  function pack(name) {   // one request at a time per pack
    if (!canUnzip) return Promise.resolve(null);
    return loading[name] || (loading[name] = (async () => {
      const cached = await cachedPack(name);
      if (DATA_URL) {
        try { return await packFromWorker(name, cached); } catch (e) { console.warn("data from the server:", e.message || e); }
      }
      try { return await packFromFirestore(name, cached); } catch (e) { console.warn("data pack from Firebase:", e.message || e); }
      return null;
    })().finally(() => { delete loading[name]; }));
  }
  function dropData() {   // signed out or no access: the data leaves this browser
    for (const k of Object.keys(packs)) delete packs[k];
    idb.clear();
  }
  const legacy = {
    meta: () => getJson("data/meta"),
    deals: async () => {
      const meta = await getJson("data/meta");
      const n = (meta && meta.deal_chunks) || 0;
      const parts = await Promise.all([...Array(n).keys()].map((i) => getJson(`data/deals_${i}`)));
      return parts.flat().filter(Boolean);
    },
    market: async () => {
      const idx = await getJson("market/_index");
      if (!idx) return null;
      const parts = await Promise.all(idx.models.map((m) => getJson(`market/${m.slug}`)));
      idx.comps = {}; idx.sold = {};
      idx.models.forEach((m, i) => { idx.comps[m.name] = (parts[i] || {}).comps || []; idx.sold[m.name] = (parts[i] || {}).sold || []; });
      return idx;
    },
  };
  const source = {
    // { v, meta, deals, germany: {stats, deals}, auctions: {stats, lots} }; v is null for the separate documents
    feed: async () => {
      const p = await pack("feed");
      if (p) return p.data;
      const [deals, meta, germany, auctions] = await Promise.all([legacy.deals(), legacy.meta(),
        getList("germany", "deals").catch(() => null), getList("auctions", "lots").catch(() => null)]);
      return { v: null, meta, deals, germany, auctions };
    },
    market: async () => {
      const p = await pack("market");
      return p ? p.data : legacy.market();
    },
  };

  function field(id, type, label, extra = "") {
    return `<label class="fld" for="${id}"><span>${esc(t(label))}</span><input id="${id}" type="${type}" ${extra}></label>`;
  }
  function msg() {
    return note ? `<div class="${noteOk ? "auth-ok" : "auth-err"}" role="status">${esc(note)}</div>` : "";
  }
  function termsBox() {
    return `<label class="chk" for="a-terms"><input type="checkbox" id="a-terms" ${form.terms ? "checked" : ""}>
      <span>${esc(t("termsAccept1"))} <a href="terms.html?lang=${lang()}" target="_blank" rel="noopener">${esc(t("termsLinkAcc"))}</a>${esc(t("termsAccept2"))}</span></label>
      <p class="terms-note">${esc(t("termsNote"))}</p>`;
  }
  const termsFields = () => ({ terms_version: TERMS_VERSION, terms_accepted_at: F.serverTimestamp() });
  async function saveTerms(ref) {
    // Fails only while the database still has the rules from before the agreement: the user is not locked out.
    try { await F.updateDoc(ref, termsFields()); } catch (e) { console.warn("Agreement not saved: publish the new firestore.rules", e); }
  }
  // ---- payment
  function payBlock(renew) {
    if (!PAY) return "";
    const price = payPrice();
    const buttons = CARD
      ? `<button class="btn primary wide" data-act="pay-card">${esc(t("payCardBtn", { price }))}</button>
        <button class="btn wide" data-act="pay">${esc(t("payCryptoBtn", { price }))}</button>`
      : `<button class="btn primary wide" data-act="pay">${esc(t("payBtn", { price }))}</button>`;
    return `<div class="pay"><div class="pay-h">${esc(t("payTitle", { price }))}</div><p>${esc(t(CARD ? "payTextCard" : "payText"))}</p>
      ${renew ? `<p class="pay-note">${esc(t("payRenewNote"))}</p>` : ""}${buttons}</div>`;
  }
  async function payApi(path, body = {}) {
    const r = await fetch(PAY.url.replace(/\/+$/, "") + path, {
      method: "POST", headers: { authorization: "Bearer " + await current.getIdToken(), "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    return j;
  }
  async function payStart(method) {
    if (!PAY || !current) return;
    note = t("payOpening"); noteOk = true;
    if (!granted) render();
    try {
      const card = method === "card" && CARD;
      const j = await payApi(card ? "/card" : "/invoice", { lang: lang() });
      if (!j.url) throw new Error("no url");
      setPaying(true, card ? "card" : "crypto");
      location.href = j.url;
    } catch (e) {
      console.error(e);
      note = t("payErr"); noteOk = false;
      if (granted) alert(note); else render();
    }
  }
  async function payPoll() {
    if (!PAY || !current) return;
    if (!paying()) { stopPayPoll(); return; }
    try {
      const j = await payApi("/check");
      payStatus = j.latest ? j.latest.status : "";
      if (j.latest && j.latest.method) payMethod = j.latest.method;
      const until = j.until ? new Date(j.until) : null;
      // a renewal is done when a payment opened access after the user went to pay (2 minutes for clock skew)
      const renewed = j.last_credited_at ? new Date(j.last_credited_at).getTime() >= payingSince() - 120e3 : !!(j.latest && j.latest.credited);
      if (j.active && (!until || until > new Date()) && (!granted || renewed)) {
        stopPayPoll(); setPaying(false); myUntil = until; myTrial = null;
        if (granted) renderAccount(); else await check();
        return;
      }
    } catch (e) { console.warn("payment check:", e); }
    if (screen === "paying" && !granted) render();
  }
  function startPayPoll() { if (!payTimer) { payTimer = setInterval(payPoll, 20000); payPoll(); } }
  function stopPayPoll() { clearInterval(payTimer); payTimer = null; }

  function rulesList(pw, email, pw2) {
    return `<ul class="pw-rules" id="pw-rules">${passwordChecks(pw, email, pw2).map(([k, ok]) => `<li class="${ok ? "ok" : ""}">${esc(t(k))}</li>`).join("")}</ul>`;
  }

  function render() {
    renderAccount();
    if (granted) { box.hidden = true; return; }
    box.hidden = false;
    const email = current ? current.email : "";
    let html = "";
    if (screen === "login") {
      html = `<form class="auth-card" id="f-login" novalidate><h2>${esc(t("loginTitle"))}</h2>
        ${field("a-email", "email", "email", 'autocomplete="email" required')}
        ${field("a-pw", "password", "password", 'autocomplete="current-password" required')}
        ${msg()}<button class="btn primary wide" type="submit">${esc(t("login"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-go="register">${esc(t("toRegister"))}</button>
        <button type="button" class="linkbtn" data-go="reset">${esc(t("forgot"))}</button>
        <a href="terms.html?lang=${lang()}" target="_blank" rel="noopener">${esc(t("termsFooter"))}</a></div></form>`;
    } else if (screen === "register") {
      html = `<form class="auth-card" id="f-register" novalidate><h2>${esc(t("registerTitle"))}</h2>
        ${field("a-email", "email", "email", 'autocomplete="email" required')}
        ${field("a-pw", "password", "password", 'autocomplete="new-password" required')}
        ${field("a-pw2", "password", "password2", 'autocomplete="new-password" required')}
        ${rulesList(form.pw || "", form.email || "", form.pw2 || "")}
        ${termsBox()}
        ${msg()}<button class="btn primary wide" type="submit">${esc(t("register"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-go="login">${esc(t("toLogin"))}</button></div></form>`;
    } else if (screen === "reset") {
      html = `<form class="auth-card" id="f-reset" novalidate><h2>${esc(t("resetTitle"))}</h2><p>${esc(t("resetText"))}</p>
        ${field("a-email", "email", "email", 'autocomplete="email" required')}
        ${msg()}<button class="btn primary wide" type="submit">${esc(t("resetSend"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-go="login">${esc(t("back"))}</button></div></form>`;
    } else if (screen === "verify") {
      html = `<div class="auth-card"><h2>${esc(t("verifyTitle"))}</h2><p>${esc(t("verifyText", { email }))}</p>${msg()}
        <button class="btn primary wide" data-act="verified">${esc(t("verifyDone"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-act="resend">${esc(t("verifyResend"))}</button>
        <button type="button" class="linkbtn" data-act="logout">${esc(t("logout"))}</button></div></div>`;
    } else if (screen === "terms") {
      html = `<div class="auth-card"><h2>${esc(t("termsTitle"))}</h2><p>${esc(t("termsGateText"))}</p>${termsBox()}${msg()}
        <button class="btn primary wide" data-act="accept-terms">${esc(t("termsContinue"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-act="logout">${esc(t("logout"))}</button></div></div>`;
    } else if (screen === "pending" || screen === "expired" || screen === "trialEnd") {
      const until = form.until ? (screen === "trialEnd" ? when(form.until) : form.until.toLocaleDateString(lang())) : "";
      const text = t(screen + (PAY ? "PayText" : "Text"), { email, date: until });
      const title = t(screen + (PAY && screen === "pending" ? "PayTitle" : "Title"));
      html = `<div class="auth-card"><h2>${esc(title)}</h2><p>${esc(text)}</p>${payBlock(false)}${msg()}
        <button class="btn ${PAY ? "" : "primary "}wide" data-act="recheck">${esc(t("checkAgain"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-act="logout">${esc(t("logout"))}</button></div></div>`;
    } else if (screen === "paying") {
      const card = payMethod === "card";
      const st = card && (!payStatus || payStatus === "waiting") ? "st_cardWaiting" : "st_" + (payStatus || "none");
      html = `<div class="auth-card"><h2>${esc(t("payWaitTitle"))}</h2><p>${esc(t(card ? "payWaitCardText" : "payWaitText"))}</p>
        <div class="pay-status"><span class="spin" aria-hidden="true"></span><span>${esc(t("payStatus", { s: t(st) }))}</span></div>${msg()}
        <button class="btn primary wide" data-act="pay-check">${esc(t("payCheck"))}</button>
        <div class="auth-links"><button type="button" class="linkbtn" data-act="pay-again">${esc(t("payAgain"))}</button>
        <button type="button" class="linkbtn" data-act="logout">${esc(t("logout"))}</button></div></div>`;
    } else {
      html = `<div class="auth-card"><p>${esc(t("checking"))}</p></div>`;
    }
    box.innerHTML = html;
    const em = $("a-email");
    if (em) em.value = form.email || "";
    if ($("a-pw")) $("a-pw").value = form.pw || "";
    if ($("a-pw2")) $("a-pw2").value = form.pw2 || "";
  }

  function renderAccount() {
    const bar = $("acct");
    if (!current || !current.emailVerified) { bar.hidden = true; bar.innerHTML = ""; return; }
    bar.hidden = false;
    const renew = PAY && !admin && myUntil;
    const trial = !admin && !myUntil && myTrial;
    const payAct = CARD ? "pay-menu" : "pay";   // with cards: first choose card or crypto
    const menu = CARD && payMenu && (renew || (trial && PAY)) ? `<span class="acct-pay"><span>${esc(t("payHow"))}</span>
        <button class="btn small" data-act="pay-card">${esc(t("payCardSmall"))}</button>
        <button class="btn small" data-act="pay">${esc(t("payCryptoSmall"))}</button></span>` : "";
    bar.innerHTML = `<span>${esc(current.email)}</span>
      ${renew ? `<span class="acct-until">${esc(t("payUntil", { date: myUntil.toLocaleDateString(lang()) }))}</span>
        <button class="btn small" data-act="${payAct}" title="${esc(t("payRenewNote"))}" aria-expanded="${payMenu}">${esc(t("payRenew"))}</button>` : ""}
      ${trial ? `<span class="acct-until">${esc(t("trialUntil", { date: when(myTrial) }))}</span>
        ${PAY ? `<button class="btn small" data-act="${payAct}" title="${esc(t("trialPayNote"))}" aria-expanded="${payMenu}">${esc(t("trialPay"))}</button>` : ""}` : ""}${menu}
      ${admin ? `<button class="btn small" data-act="admin">${esc(t("users"))}</button>` : ""}
      <button class="btn small" data-act="logout">${esc(t("logout"))}</button>`;
  }

  // A date with the time, for the end of the trial (it ends at the registration time of day).
  const when = (d) => d.toLocaleString(lang(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  // Re-check access the moment it ends (the trial, a paid month or the free period), so the page does not
  // keep showing the feed to someone whose access has just ended.
  function checkAt(end) {
    clearTimeout(endTimer); endTimer = null;
    const ms = end ? end.getTime() - Date.now() + 2000 : 0;
    if (ms > 0 && ms < 2 ** 31 - 1) endTimer = setTimeout(() => check().catch((e) => console.warn("access re-check:", e)), ms);
  }

  // ---- access check after sign-in
  async function check() {
    note = "";
    if (!current) { stopPayPoll(); checkAt(null); myUntil = myTrial = null; granted = false; screen = screen === "register" || screen === "reset" ? screen : "login"; window.ahStop?.(); dropData(); render(); return; }
    if (!current.emailVerified) { granted = false; screen = "verify"; render(); return; }
    screen = "checking"; render();
    await current.getIdToken(true);  // the token must carry email_verified for the database rules
    try {
      await F.getDocs(F.query(F.collection(F.db, "users"), F.limit(1)));  // only the admin may list users (1 document is enough)
      admin = true;
    } catch { admin = false; }
    const ref = F.doc(F.db, "users", current.uid);
    let snap = await F.getDoc(ref);
    const accepted = termsLocal(current.email);
    if (!snap.exists()) {
      const base = { email: current.email, created_at: F.serverTimestamp(), active: false };
      try { await F.setDoc(ref, accepted ? { ...base, ...termsFields() } : base); }
      catch (e) { if (!accepted) throw e; await F.setDoc(ref, base); }  // the database rules from before the agreement
      snap = await F.getDoc(ref);
    }
    const u = snap.data() || {};
    // The current user agreement must be accepted before anything else (the admin is the owner).
    if (!admin && u.terms_version !== TERMS_VERSION) {
      if (!accepted) { granted = false; window.ahStop?.(); dropData(); form.terms = false; screen = "terms"; render(); return; }
      await saveTerms(ref);
    }
    const until = u.until && u.until.toDate ? u.until.toDate() : null;
    const now = new Date();
    const paidOk = u.active === true && (!until || until > now);
    // The free period and the trial mark are read only when they can matter: not while a payment runs (when it ends,
    // the re-check reads them) and not for the admin — two document reads less for every visit of a paying user.
    const extra = !admin && !paidOk;
    let freeUntil = null;
    if (extra) {
      try {
        const acc = await F.getDoc(F.doc(F.db, "config", "access"));
        const fu = acc.exists() ? acc.data().free_until : null;
        freeUntil = fu && fu.toDate ? fu.toDate() : null;
      } catch { freeUntil = null; }
    }
    const created = u.created_at && u.created_at.toDate ? u.created_at.toDate() : null;
    // an email whose account the admin deleted gets no new trial (trial_used, checked by the rules too)
    let trialUsed = false;
    if (extra) {
      try { trialUsed = (await F.getDoc(F.doc(F.db, "trial_used", await emailKey(current.email)))).exists(); } catch { trialUsed = false; }
    }
    // a creation time far in the future (a forged record) gives no trial; a few minutes of clock skew is fine
    const trialEnd = !trialUsed && created && created.getTime() < now.getTime() + 3600e3 ? new Date(created.getTime() + TRIAL_DAYS * 864e5) : null;
    const freeOk = !!freeUntil && freeUntil > now;
    const trialOk = !!trialEnd && trialEnd > now;
    const ok = admin || freeOk || paidOk || trialOk;
    myUntil = paidOk && until ? until : null;
    myTrial = !paidOk && trialOk ? trialEnd : null;
    if (ok) {
      // access ends at the latest of the reasons that grant it; an unlimited one never ends
      const ends = [freeOk && freeUntil, paidOk && (until || null), trialOk && trialEnd].filter((x) => x !== false);
      checkAt(admin || ends.includes(null) ? null : new Date(Math.max(...ends)));
      if (!granted) { granted = true; window.ahStart?.(source); }
      render();
      if (paying()) startPayPoll(); else stopPayPoll();   // a renewal: the new end date shows up by itself
      return;
    }
    granted = false; window.ahStop?.(); dropData(); checkAt(null);
    form.until = until;
    if (paying()) { screen = "paying"; render(); startPayPoll(); return; }
    // paid (or admin-given) access that has ended — the Worker also unticks "active" then
    screen = until && until <= now ? "expired" : trialEnd ? "trialEnd" : "pending";
    if (screen === "trialEnd") form.until = trialEnd;
    render();
  }

  // ---- admin panel
  async function renderAdmin() {
    const panel = $("admin");
    if (!panel.hidden) { panel.hidden = true; return; }
    panel.hidden = false;
    panel.innerHTML = `<h2>${esc(t("adminTitle"))}</h2><p class="calc-msg">${esc(t("checking"))}</p>`;
    const snaps = await F.getDocs(F.collection(F.db, "users"));
    const rows = snaps.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => ((b.created_at && b.created_at.seconds) || 0) - ((a.created_at && a.created_at.seconds) || 0));
    const day = (ts) => (ts && ts.toDate ? ts.toDate().toISOString().slice(0, 10) : "");
    const self = (r) => !!(r.email && current && r.email === current.email);
    const trialDay = (r) => {
      if (self(r)) return t("adminSelf");
      if (!r.created_at || !r.created_at.toDate) return "—";
      return new Date(r.created_at.toDate().getTime() + TRIAL_DAYS * 864e5).toISOString().slice(0, 10);
    };
    // emails of deleted accounts: registering again gives no trial
    let used = new Set();
    try { used = new Set((await F.getDocs(F.collection(F.db, "trial_used"))).docs.map((d) => d.id)); } catch { used = new Set(); }
    await Promise.all(rows.map(async (r) => { r.trialUsed = !!r.email && used.has(await emailKey(r.email)); }));
    // the same reasons as the database rules: admin, open (with or without an end date), trial, closed
    const now = new Date();
    const status = (r) => {
      if (self(r)) return ["ok", t("stAdmin")];
      const until = r.until && r.until.toDate ? r.until.toDate() : null;
      if (r.active === true && !until) return ["ok", t("stForever")];
      if (r.active === true && until > now) return ["ok", t("stOpen", { date: until.toLocaleDateString(lang()) })];
      const created = r.created_at && r.created_at.toDate ? r.created_at.toDate() : null;
      const tEnd = created ? new Date(created.getTime() + TRIAL_DAYS * 864e5) : null;
      if (!r.trialUsed && tEnd && tEnd > now && created.getTime() < now.getTime() + 3600e3) return ["trial", t("stTrial", { date: when(tEnd) })];
      if (until && until <= now) return ["off", t("stEnded", { date: until.toLocaleDateString(lang()) })];
      if (r.trialUsed) return ["off", t("stNoTrial")];
      if (tEnd) return ["off", t("stTrialEnded", { date: when(tEnd) })];
      return ["off", t("stClosed")];
    };
    let free = null;
    try { const acc = await F.getDoc(F.doc(F.db, "config", "access")); free = acc.exists() ? acc.data().free_until : null; } catch { free = null; }
    const freeOn = free && free.toDate && free.toDate() > now;
    panel.innerHTML = `<h2>${esc(t("freeTitle"))}</h2><p class="calc-msg">${esc(t("freeHint"))}</p>
      ${freeOn ? `<p class="free-warn" role="alert">${esc(t("freeOn", { date: free.toDate().toLocaleDateString(lang()) }))}</p>` : ""}
      <div class="acts" data-free="1"><label class="fld" style="flex-direction:row;display:flex;align-items:center;gap:8px">${esc(t("freeUntil"))}
        <input type="date" class="free-until" value="${esc(day(free))}"></label>
        <button class="btn small" data-act="save-free">${esc(t("save"))}</button> <span class="u-saved free-saved"></span></div>
      <h2>${esc(t("adminTitle"))}</h2><p class="calc-msg">${esc(t("adminHint"))} ${esc(t("adminTrialHint"))}</p>
      <div class="admin-table"><table><thead><tr><th>${esc(t("colEmail"))}</th><th>${esc(t("colState"))}</th><th>${esc(t("colCreated"))}</th><th>${esc(t("colTrial"))}</th>
      <th>${esc(t("colTerms"))}</th><th>${esc(t("colPaid"))}</th><th>${esc(t("colActive"))}</th><th>${esc(t("colUntil"))}</th><th></th></tr></thead><tbody>
      ${rows.map((r) => { const [cls, st] = status(r); return `<tr data-uid="${esc(r.id)}" data-email="${esc(r.email || "")}"><td>${esc(r.email)}</td>
        <td><span class="st ${cls}">${esc(st)}</span></td><td>${esc(day(r.created_at))}</td>
        <td>${esc(trialDay(r))}</td>
        <td>${r.terms_version ? esc(day(r.terms_accepted_at) + (r.terms_version !== TERMS_VERSION ? ` (${t("termsOld")})` : "")) : "—"}</td>
        <td>${esc(day(r.last_paid_at) || "—")}</td>
        <td><input type="checkbox" class="u-active" aria-label="${esc(t("colActive"))}" ${r.active ? "checked" : ""}></td>
        <td><input type="date" class="u-until" aria-label="${esc(t("colUntil"))}" value="${esc(day(r.until))}"></td>
        <td><button class="btn small" data-act="save-user">${esc(t("save"))}</button>
          ${self(r) ? "" : `<button class="btn small danger" data-act="del-user">${esc(t("delBtn"))}</button>`} <span class="u-saved"></span></td></tr>`; }).join("")}
      </tbody></table></div>${await paymentsTable(day)}`;
  }

  async function paymentsTable(day) {
    if (!PAY) return "";
    let rows = [];
    try {
      const snaps = await F.getDocs(F.query(F.collection(F.db, "payments"), F.orderBy("created_at", "desc"), F.limit(50)));
      rows = snaps.docs.map((d) => d.data());
    } catch (e) { console.warn("payments:", e); }
    const coin = (r) => (r.pay_currency === "card" ? t("payCardShort") : (r.pay_currency || "").toUpperCase() + (r.actually_paid ? " " + r.actually_paid : ""));
    return `<h2>${esc(t("paymentsTitle"))}</h2>${rows.length ? `<div class="admin-table"><table><thead><tr><th>${esc(t("colDate"))}</th>
      <th>${esc(t("colEmail"))}</th><th>${esc(t("colAmount"))}</th><th>${esc(t("colStatus"))}</th><th>${esc(t("colUntil"))}</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(day(r.created_at))}</td><td>${esc(r.email)}</td><td>${esc((r.price_amount ?? "") + " $ · " + coin(r))}</td>
        <td>${r.credited ? "✓ " : ""}${esc(t("st_" + r.status) === "st_" + r.status ? r.status : t("st_" + r.status))}</td><td>${esc(day(r.until))}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="calc-msg">${esc(t("paymentsEmpty"))}</p>`}`;
  }

  async function saveUser(tr) {
    const active = tr.querySelector(".u-active").checked;
    const date = tr.querySelector(".u-until").value;
    const until = date ? F.Timestamp.fromDate(new Date(date + "T23:59:59")) : null;
    const out = tr.querySelector(".u-saved");
    try {
      await F.updateDoc(F.doc(F.db, "users", tr.dataset.uid), { active, until });
      out.textContent = t("saved");
    } catch (e) { out.textContent = errorText(e); }
  }

  // Through the payment Worker (deletes the sign-in account too); before the Worker is updated, only the record here.
  async function deleteUser(tr) {
    const uid = tr.dataset.uid, email = tr.dataset.email;
    if (!confirm(t("delConfirm", { email }))) return;
    const out = tr.querySelector(".u-saved");
    tr.querySelectorAll("button, input").forEach((x) => { x.disabled = true; });
    out.textContent = "…";
    let done = null;
    if (PAY) { try { done = await payApi("/admin/delete", { uid }); } catch (e) { console.warn("delete through the payment server:", e); } }
    try {
      if (!done) {
        try { await F.setDoc(F.doc(F.db, "trial_used", await emailKey(email)), { deleted_at: F.serverTimestamp() }); }
        catch (e) { console.warn("trial mark not saved: publish the new firestore.rules", e); }
        await F.deleteDoc(F.doc(F.db, "users", uid));
      }
      tr.classList.add("gone");
      out.textContent = done && done.auth_deleted ? t("delDone") : t("delNoLogin");
    } catch (e) {
      out.textContent = errorText(e);
      tr.querySelectorAll("button, input").forEach((x) => { x.disabled = false; });
    }
  }

  async function saveFree() {
    const date = document.querySelector(".free-until").value;
    const out = document.querySelector(".free-saved");
    try {
      await F.setDoc(F.doc(F.db, "config", "access"), { free_until: date ? F.Timestamp.fromDate(new Date(date + "T23:59:59")) : null });
      out.textContent = t("saved");
    } catch (e) { out.textContent = errorText(e); }
  }

  // ---- events
  document.addEventListener("input", (e) => {
    if (!box.contains(e.target)) return;
    if (e.target.id === "a-email") form.email = e.target.value.trim();
    if (e.target.id === "a-pw") form.pw = e.target.value;
    if (e.target.id === "a-pw2") form.pw2 = e.target.value;
    if (e.target.id === "a-terms") { form.terms = e.target.checked; return; }
    if (screen === "register" && $("pw-rules")) $("pw-rules").outerHTML = rulesList(form.pw || "", form.email || "", form.pw2 || "");
  });
  document.addEventListener("change", (e) => { if (e.target.id === "a-terms") form.terms = e.target.checked; });
  document.addEventListener("submit", async (e) => {
    if (!box.contains(e.target)) return;
    e.preventDefault();
    note = ""; noteOk = false;
    const btn = e.target.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    try {
      if (e.target.id === "f-login") {
        await A.signInWithEmailAndPassword(A.auth, form.email || "", form.pw || "");
      } else if (e.target.id === "f-register") {
        if (!form.terms) { note = t("errTerms"); render(); return; }
        if (!passwordChecks(form.pw || "", form.email || "", form.pw2 || "").every(([, ok]) => ok)) {
          note = (form.pw || "") !== (form.pw2 || "") ? t("errMismatch") : t("errWeak");
          render(); return;
        }
        termsRemember(form.email);
        const cred = await A.createUserWithEmailAndPassword(A.auth, form.email || "", form.pw || "");
        await A.sendEmailVerification(cred.user, { url: location.origin + location.pathname });
      } else if (e.target.id === "f-reset") {
        await A.sendPasswordResetEmail(A.auth, form.email || "");
        note = t("resetDone", { email: form.email || "" }); noteOk = true;
        render();
      }
      form.pw = form.pw2 = "";
    } catch (err) {
      note = errorText(err); render();
    } finally {
      if (btn && btn.isConnected) btn.disabled = false;
    }
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.go) { screen = b.dataset.go; note = ""; render(); return; }
    const act = b.dataset.act;
    if (!act) return;
    if (act === "logout") {
      granted = false; admin = false; $("admin").hidden = true;
      try { localStorage.removeItem(ticketKey()); } catch { /* private mode */ }
      await A.signOut(A.auth); return;
    }
    if (act === "admin") { renderAdmin(); return; }
    if (act === "save-user") { saveUser(b.closest("tr")); return; }
    if (act === "del-user") { deleteUser(b.closest("tr")); return; }
    if (act === "save-free") { saveFree(); return; }
    if (act === "pay" || act === "pay-card") { b.disabled = true; await payStart(act === "pay-card" ? "card" : "crypto"); b.disabled = false; return; }
    if (act === "pay-menu") { payMenu = !payMenu; renderAccount(); return; }
    if (act === "pay-again") { stopPayPoll(); setPaying(false); payStatus = ""; b.disabled = true; try { await check(); } catch (err) { note = errorText(err); noteOk = false; render(); } return; }
    if (act === "pay-check") { b.disabled = true; await payPoll(); if (b.isConnected) b.disabled = false; return; }
    if (act === "accept-terms") {
      if (!form.terms) { note = t("errTerms"); noteOk = false; render(); return; }
      termsRemember(current.email);
      b.disabled = true;
      try { await check(); } catch (err) { note = errorText(err); noteOk = false; render(); }
      return;
    }
    if (act === "resend") {
      try { await A.sendEmailVerification(current, { url: location.origin + location.pathname }); note = t("verifySent"); noteOk = true; }
      catch (err) { note = errorText(err); noteOk = false; }
      render(); return;
    }
    if (act === "verified" || act === "recheck") {
      b.disabled = true;
      try {
        await A.reload(current);
        current = A.auth.currentUser;
        if (act === "verified" && !current.emailVerified) { note = t("verifyNotYet"); noteOk = false; render(); return; }
        await check();
      } catch (err) { note = errorText(err); noteOk = false; render(); }
    }
  });
  document.addEventListener("ah-lang", () => { render(); if (!$("admin").hidden) { $("admin").hidden = true; renderAdmin(); } });

  A.onAuthStateChanged(A.auth, (user) => {
    current = user;
    check().catch((err) => { note = errorText(err); noteOk = false; screen = "login"; render(); });
  });
}

main();
