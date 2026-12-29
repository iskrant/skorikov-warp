const { existsSync } = require('node:fs');
const { chromium } = require('playwright');

const base = new URL((process.env.SITE_URL || 'https://skorikov.su').replace(/\/+$/, '') + '/');
const snap = '/snap/bin/chromium';

function launch() {
    return chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || (existsSync(snap) ? snap : undefined),
        args: ['--no-proxy-server'],
    });
}

module.exports = { base, launch };
