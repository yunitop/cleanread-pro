/* CleanRead Pro — runtime configuration (edit before publishing) */
var CR_CONFIG = {
  EXTENSION_NAME: 'CleanRead Pro',
  VERSION: '1.0.0',

  /*
   * ▼▼▼ GUMROAD PRODUCT ID — PASTE HERE ▼▼▼
   * Gumroad license verification posts to https://api.gumroad.com/v2/licenses/verify
   * with this product_id. Create the "CleanRead Pro" product on Gumroad
   * ($14.99 lifetime), then paste its product_id (Product → Advanced →
   * "License key" section) between the quotes below.
   *
   * While GUMROAD_PRODUCT_ID is an empty string, Gumroad license keys cannot be
   * verified (the popup shows a "store not connected" message) and only the
   * reviewer demo key unlocks Pro — see README.md / STORE_LISTING.md.
   */
  GUMROAD_PRODUCT_ID: '',

  GUMROAD_PRODUCT_PERMALINK: 'cleanread-pro',
  PURCHASE_URL: 'https://goodpicklab.gumroad.com/l/cleanread-pro',

  /* Free plan: Markdown (.md) downloads per calendar month. */
  FREE_MD_LIMIT: 5
};
if (typeof module === 'object' && module.exports) module.exports = CR_CONFIG;
