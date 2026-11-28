// Pings the notify server about changed feeds once a production deploy is
// live. The server comes from `notifyServer` in content/_data/site.json, and
// the fingerprints of the last ping are kept in Netlify's build cache.
import { run } from '../../scripts/ping-feeds.js';

const STATE = '.cache/rsscloud.json';

export default {
  async onSuccess({ utils, constants }) {
    if (constants.IS_LOCAL || process.env.CONTEXT !== 'production') {
      console.log('Not a production deploy, so no feeds are pinged.');
      return;
    }
    await utils.cache.restore(STATE);
    await run();
    await utils.cache.save(STATE);
  },
};
