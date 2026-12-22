/* CleanRead Pro — runtime configuration (edit before publishing) */
var CR_CONFIG = {
  EXTENSION_NAME: 'CleanRead Pro',
  VERSION: '1.0.1',

  /*
   * GUMROAD PRODUCT ID — CleanRead Pro on Goodpick Lab ($14.99 lifetime)
   * https://goodpicklab.gumroad.com/l/cleanread-pro
   * Gumroad license verification posts to https://api.gumroad.com/v2/licenses/verify
   * with this product_id. Find it in the Gumroad dashboard: product → Share →
   * Advanced → product_id.
   *
   * If GUMROAD_PRODUCT_ID is empty, Gumroad license keys cannot be verified (the
   * popup shows a "store not connected" message) and only the reviewer demo key
   * unlocks Pro — see README.md / STORE_LISTING.md.
   */
  GUMROAD_PRODUCT_ID: 'o9cr-KBsjSwO3akSBkycPw==',

  GUMROAD_PRODUCT_PERMALINK: 'cleanread-pro',
  PURCHASE_URL: 'https://goodpicklab.gumroad.com/l/cleanread-pro',

  /* Free plan: Markdown (.md) downloads per calendar month. */
  FREE_MD_LIMIT: 5
};
if (typeof module === 'object' && module.exports) module.exports = CR_CONFIG;
