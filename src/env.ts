export interface Env {
  DB: D1Database;
  ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  GOOGLE_OWNER_SUBJECT: string;
  APP_HMAC_KEY: string;
  UPI_VPA?: string;
}
