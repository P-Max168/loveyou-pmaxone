interface Env {
  PAYMENT_BANK_NAME?: string;
  PAYMENT_ACCOUNT_NAME?: string;
  PAYMENT_ACCOUNT_NUMBER?: string;
  PAYMENT_PROMPTPAY_ID?: string;
  WEBHOOK_URL?: string;
  WEBHOOK_SECRET?: string;
  /** Messaging API channel access token for @499ojibh. Not the LINE Login secret. */
  LINE_NOTIFY_CHANNEL_ACCESS_TOKEN?: string;
  /** Messaging API channel secret. Verifies the OA webhook that reveals push user IDs. */
  LINE_NOTIFY_CHANNEL_SECRET?: string;
  /** Comma-separated Messaging API user IDs. Not the same value as LINE Login unless one provider. */
  ADMIN_NOTIFY_LINE_USER_IDS?: string;
}
