# Пульс закладу (Next.js 15 GitHub Edition) — КНП «Долинська БЛ»

Повністю укомплектований репозиторій для прямого розгортання з **GitHub** на безкоштовний домен Google (**Firebase App Hosting** `*.hosted.app` або **Google Cloud Run** `*.run.app`).

## Що вже включено в архів (без потреби створювати файли вручну)
- `.gitignore`, `.npmrc` (`legacy-peer-deps=true`), `.dockerignore`
- `apphosting.yaml` — конфігурація 2 GiB RAM, `minInstances: 0` та PIN-коду (`2026`) для Firebase App Hosting
- `Dockerfile` — оптимізований `standalone` образ на порт `8080` для Cloud Run
- `public/robots.txt` — заборона індексації панелі пошуковими системами
- Вбудоване вивантаження таблиць у `.xlsx` та друк у PDF прямо з інтерфейсу браузера

## Деплой через GitHub -> Firebase App Hosting (3 кліки)
1. Завантажте вміст цієї папки у приватний репозиторій GitHub (`main`).
2. Відкрийте Firebase Console -> **Build -> App Hosting -> Get started**.
3. Оберіть репозиторій і натисніть **Finish and deploy** (PIN за замовчуванням: `2026`).
"# dbl-pulse" 
