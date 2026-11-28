// Sends webmentions for changed posts once a production deploy is live. What
// was sent is kept in Netlify's build cache, so each post sends only when it
// changes.
import { run } from '../../scripts/send-webmentions.js';

const RECORD = '.cache/webmentions-sent.json';

export default {
  async onSuccess({ utils, constants }) {
    if (constants.IS_LOCAL || process.env.CONTEXT !== 'production') {
      console.log('Not a production deploy, so no webmentions are sent.');
      return;
    }
    await utils.cache.restore(RECORD);
    await run();
    await utils.cache.save(RECORD);
  },
};
