interface Env {
  PAYMENT_BANK_NAME?: string;
  PAYMENT_ACCOUNT_NAME?: string;
  PAYMENT_ACCOUNT_NUMBER?: string;
  PAYMENT_PROMPTPAY_ID?: string;
  WEBHOOK_URL?: string;
  WEBHOOK_SECRET?: string;
  /**
   * Optional fixed Messaging API token for @499ojibh.
   * If set, it is used as-is and no stateless token is minted.
   * Do not reissue the channel's long-lived token; pmaxlab-oa-translator holds it.
   */
  LINE_NOTIFY_CHANNEL_ACCESS_TOKEN?: string;
  /** Messaging API channel ID. With the channel secret, mints a 15-minute stateless token. */
  LINE_NOTIFY_CHANNEL_ID?: string;
  /** Messaging API channel secret for @499ojibh. Not the LINE Login secret. */
  LINE_NOTIFY_CHANNEL_SECRET?: string;
  /** Comma-separated Messaging API user IDs. Not the same value as LINE Login unless one provider. */
  ADMIN_NOTIFY_LINE_USER_IDS?: string;
  /** Optional https endpoint. The owner's assistant is POSTed here on new orders and LINE chats. */
  BOT_WAKE_URL?: string;
  /** Bearer token for BOT_WAKE_URL. Both must be set or the wake is skipped. */
  BOT_WAKE_SECRET?: string;
  /** Bearer token for /bot/*. If unset, those routes respond 404. */
  BOT_API_KEY?: string;
}
