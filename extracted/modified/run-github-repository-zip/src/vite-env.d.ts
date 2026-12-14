/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** نشانی بک‌اند مستقل؛ خالی = همان Origin (پشت Nginx) */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
