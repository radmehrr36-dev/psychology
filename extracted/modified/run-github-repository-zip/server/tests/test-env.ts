/** محیط تست — مقادیر ساختگی و غیرمحرمانه؛ هیچ اتصال واقعی در تست‌های واحد برقرار نمی‌شود. */
process.env.NODE_ENV ??= "test";
process.env.DATABASE_URL ||= "mysql://ariasaze_test:ariasaze_test@127.0.0.1:3306/ariasaze_test";
process.env.SESSION_SECRET ??= "test-session-secret-0123456789abcdef0123456789abcdef";
process.env.SECRETS_MASTER_KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";
process.env.PUBLIC_APP_URL ??= "http://127.0.0.1:5173";
process.env.APP_ORIGINS ??= "http://127.0.0.1:5173";
