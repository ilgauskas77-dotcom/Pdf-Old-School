# GranSheet

Standalone GranSheet (SPV Paper Timesheet) web app ready for **GitHub**, **Cloudflare Pages**, and static hosting.

## Deploy to Cloudflare Pages (via GitHub)
1. Upload/push all files from this folder to a new GitHub repository.
2. In Cloudflare Dashboard -> **Workers & Pages** -> **Create** -> **Pages** -> **Connect to Git**.
3. Select your GitHub repository and use these settings:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Deploy — `public/_redirects` and `functions/api/assistant/parse.ts` are already configured.
5. For **Denzel AI** (voice & text assistant): in Cloudflare Dashboard -> **Workers & Pages** -> your project -> **Settings** -> **Variables and Secrets**, add **`GROQ_API_KEY`** (recommended primary: Whisper + Llama 3.3) and/or **`GEMINI_API_KEY`** (automatic backup), then redeploy.

## Local / Static Build
1. Run `npm install` and `npm run build`.
2. Deploy the generated `dist/` folder (`base: '/'` is configured in `vite.config.ts`). Note: static hosting without Functions/Express does not run `/api/assistant/parse` for Denzel AI.

