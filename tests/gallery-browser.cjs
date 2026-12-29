// Run after Hugo build: NODE_PATH=<playwright install>/node_modules node tests/gallery-browser.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || '/snap/bin/chromium',
        headless: true,
        args: ['--no-sandbox', '--no-proxy-server'],
    });
    try {
        const context = await browser.newContext({ ignoreHTTPSErrors: true });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/mc.yandex.ru/**', route => route.abort());
        const base = process.env.SITE_URL || 'https://gallery.skorikov.su';
        await page.goto(`${base}/en/`);
        const html = await page.content();
        assert.match(html, /<!-- release: commit=[a-f0-9]{40}(?:-dirty)? built_at=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z -->/);
        assert.equal(await page.locator('.lang-link').getAttribute('href'), '/');
        assert.match(await page.locator('.gallery-item img').first().getAttribute('alt'), /^Painting /);
        assert.equal(await page.locator('link[hreflang="ru-ru"]').getAttribute('href'), 'https://skorikov.su/');
        assert.equal(await page.locator('link[hreflang="en-us"]').getAttribute('href'), 'https://skorikov.su/en/');
        assert.equal(await page.title(), 'Igor Skorikov - Gallery');
        for (const img of await page.locator('.gallery-item img').all()) {
            assert.ok(Number(await img.getAttribute('width')) > 0);
            assert.ok(Number(await img.getAttribute('height')) > 0);
        }
        console.log('PASS language links, SEO, translations, thumbnail dimensions');

        const cards = page.locator('.gallery-item');
        const links = () => cards.evaluateAll(items => items.map(item => item.href));
        const order = await links();
        for (const width of [1280, 390, 1280]) {
            await page.setViewportSize({ width, height: 720 });
            assert.deepEqual(await links(), order);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        const thumb = cards.first().locator('img');
        await thumb.evaluate(img => img.decode());
        await thumb.hover();
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.gallery-item img')).opacity === '0.9');
        await page.mouse.move(0, 0);
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.gallery-item img')).opacity === '1');
        console.log('PASS responsive grid, gallery order and thumbnail hover');

        const image = page.locator('#lightbox-image');
        const item = cards.nth(20);
        await item.focus();
        const scrollBefore = await page.evaluate(() => window.scrollY);
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('#lightbox').getAttribute('aria-hidden'), 'false');
        assert.equal(await page.evaluate(() => document.activeElement.className), 'lightbox-close');
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.className), 'lightbox-close');
        const src = await image.getAttribute('src');
        assert.equal(src, await item.getAttribute('href'));
        await page.keyboard.press('ArrowRight');
        assert.notEqual(await image.getAttribute('src'), src);
        await page.keyboard.press('ArrowLeft');
        assert.equal(await image.getAttribute('src'), src);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#lightbox').getAttribute('aria-hidden'), 'true');
        assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - scrollBefore) <= 1);
        assert.equal(await item.evaluate(el => el === document.activeElement), true);
        console.log('PASS keyboard open/navigation/close, focus trap, scroll restoration');

        await page.keyboard.press('Enter');
        await image.evaluate(img => img.decode());
        await page.setViewportSize({ width: 390, height: 640 });
        await page.waitForTimeout(100);
        const box = await image.boundingBox();
        assert.ok(box.width <= 390 && box.height <= 576);
        await page.locator('.lightbox-close').click();
        assert.equal(await page.locator('#lightbox').getAttribute('aria-hidden'), 'true');
        console.log('PASS cached image resize and close button on mobile viewport');

        async function checkPainting(index) {
            await image.evaluate(img => img.decode());
            assert.equal(await image.evaluate(img => img.src), order.at(index));
            const title = await page.locator('.lightbox-title').textContent();
            assert.ok(title.trim());
            assert.equal(await image.getAttribute('alt'), title);
            return title;
        }

        await cards.last().click();
        const lastTitle = await checkPainting(-1);
        await page.keyboard.press('Escape');
        await cards.first().click();
        const firstTitle = await checkPainting(0);
        assert.notEqual(firstTitle, lastTitle);
        await page.keyboard.press('ArrowLeft');
        assert.equal(await checkPainting(-1), lastTitle);
        const { width, height } = await image.boundingBox();
        await image.click({ position: { x: width * 0.75, y: height / 2 } });
        assert.equal(await checkPainting(0), firstTitle);
        console.log('PASS circular navigation, captions, alt and single click');

        function gesture(img, action) {
            const send = (type, points, ended = []) => {
                const touch = ([identifier, clientX, clientY]) => new Touch({ identifier, target: img, clientX, clientY });
                img.dispatchEvent(new TouchEvent(type, {
                    bubbles: true, cancelable: true,
                    touches: points.map(touch), changedTouches: ended.map(touch),
                }));
            };
            if (action === 'swipe') {
                send('touchstart', [[1, 300, 200]]);
                send('touchmove', [[1, 150, 200]]);
                send('touchend', [], [[1, 100, 200]]);
                img.click();
                return;
            }
            send('touchstart', [[1, 100, 200], [2, 200, 200]]);
            send('touchmove', [[1, 50, 200], [2, 250, 200]]);
            send('touchend', [], [[1, 50, 200], [2, 250, 200]]);
            send('touchstart', [[1, 100, 200]]);
            send('touchmove', [[1, 150, 200]]);
            send('touchend', [], [[1, 150, 200]]);
        }
        await image.evaluate(gesture, 'swipe');
        await checkPainting(1);
        await page.keyboard.press('Escape');
        console.log('PASS swipe followed by compatibility click advances once');

        await item.focus();
        await page.keyboard.press('Enter');
        await image.evaluate(gesture, 'pinch-pan');
        assert.equal(await image.evaluate(img => img.style.transform), 'scale(2) translate(25px, 0px)');
        await image.dispatchEvent('click');
        assert.equal(await image.getAttribute('src'), src);
        await page.keyboard.press('Escape');
        console.log('PASS pinch/pan displacement and no accidental navigation while zoomed');

        await page.locator('.lang-link').click();
        assert.match(await page.locator('.gallery-item img').first().getAttribute('alt'), /^Картина /);
        assert.equal(await page.locator('.lang-link').getAttribute('href'), '/en/');
        assert.deepEqual(errors, []);
        console.log('PASS Russian return route and no JavaScript exceptions');

        const plain = await browser.newContext({ ignoreHTTPSErrors: true, javaScriptEnabled: false });
        const plainPage = await plain.newPage();
        await plainPage.route('**/mc.yandex.ru/**', route => route.abort());
        for (const path of ['/', '/en/']) {
            await plainPage.goto(base + path);
            const first = plainPage.locator('.gallery-item').first();
            const href = await first.getAttribute('href');
            await first.click();
            assert.equal(new URL(plainPage.url()).pathname, href);
            await plainPage.locator('img').evaluate(img => img.decode());
        }
        console.log('PASS full image remains accessible without JavaScript');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
