// Run after Hugo build: NODE_PATH=<playwright install>/node_modules node tests/gallery-browser.cjs
const { base, launch } = require('./gallery-site.cjs');
const assert = require('node:assert/strict');

(async () => {
    const browser = await launch();
    try {
        const context = await browser.newContext();
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/mc.yandex.ru/**', route => route.abort());
        const en = new URL('en/', base);
        const canonical = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
            ? new URL('https://skorikov.su/') : base;
        const release = /<!-- release: commit=[a-f0-9]{40}(?:-dirty)? built_at=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z -->/;
        await page.goto(en.href);
        const marker = (await page.content()).match(release)?.[0];
        assert.ok(marker, 'Missing release marker');
        assert.equal(await page.locator('.lang-link').getAttribute('href'), base.pathname);
        assert.match(await page.locator('.gallery-item img').first().getAttribute('alt'), /^Painting /);
        assert.equal(await page.locator('link[hreflang="ru-ru"]').getAttribute('href'), canonical.href);
        assert.equal(await page.locator('link[hreflang="en-us"]').getAttribute('href'), new URL('en/', canonical).href);
        assert.equal(await page.title(), 'Igor Skorikov - Gallery');
        for (const img of await page.locator('.gallery-item img').all()) {
            assert.ok(Number(await img.getAttribute('width')) > 0);
            assert.ok(Number(await img.getAttribute('height')) > 0);
        }
        console.log('PASS language links, SEO, translations, thumbnail dimensions');

        if (process.env.CHECK_EXHIBITION) {
            for (const [path, lang] of [['', 'ru'], ['en/', 'en']]) {
                await page.goto(new URL(path, base).href);
                const link = page.locator('a.exhibition');
                const suffix = lang === 'en' ? '?lang=en' : '';
                const hall = new URL('exhibitions/2026-10/', base).pathname;
                assert.equal(await link.getAttribute('href'), hall + suffix);
                await link.locator('img').evaluate(img => img.decode());
                assert.equal(await page.locator('.gallery-item').count(), 78);
                assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
                    .some(r => /gallery[.](glb|json)|\/art\//.test(r.name))), false);
                await link.focus();
                await page.keyboard.press('Enter');
                await page.waitForSelector('#view, #list[open]');
                assert.equal(await page.locator('html').getAttribute('lang'), lang);
                assert.equal(await page.locator('article').count(), 50);
                await page.locator('.home:visible').last().click();
                await page.waitForURL(new URL(path, base).href);
            }
            console.log('PASS exhibition entrance, language and return links');
        }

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
        assert.equal(await page.locator('.lang-link').getAttribute('href'), en.pathname);
        assert.equal((await page.content()).match(release)?.[0], marker);
        assert.deepEqual(await links(), order);
        console.log(base.href, marker, order.length, 'paintings on both pages');
        assert.deepEqual(errors, []);
        console.log('PASS Russian return route and no JavaScript exceptions');

        const plain = await browser.newContext({ javaScriptEnabled: false });
        const plainPage = await plain.newPage();
        await plainPage.route('**/mc.yandex.ru/**', route => route.abort());
        for (const url of [base, en]) {
            await plainPage.goto(url.href);
            assert.equal(await plainPage.locator('h1').textContent(), url === base ? 'Игорь Скориков' : 'Igor Skorikov');
            assert.equal(await plainPage.locator('.lang-link').textContent(), url === base ? 'EN' : 'RU');
            assert.equal(await plainPage.locator('footer img:not([loading="lazy"])').count(), 0);
            assert.ok(await plainPage.locator('.artist-bio p').count() > 1);
            for (const width of [320, 390, 768, 1366, 1440]) {
                await plainPage.setViewportSize({ width, height: 768 });
                const layout = await plainPage.evaluate(() => {
                    const cards = [...document.querySelectorAll('.gallery-item img')].map(img => img.getBoundingClientRect());
                    return {
                        width: document.documentElement.scrollWidth,
                        top: cards[0].top,
                        visible: cards.filter(card => card.bottom <= innerHeight).length,
                        banner: document.querySelector('.exhibition')?.offsetHeight,
                    };
                });
                assert.equal(layout.width, width);
                assert.ok(layout.top <= 220);
                if (width === 1366) assert.ok(layout.visible >= 4);
                if (layout.banner) {
                    const [min, max] = width <= 640 ? [72, 90] : [90, 110];
                    assert.ok(layout.banner >= min && layout.banner <= max);
                }
            }
            for (const id of ['about', 'gallery', 'contacts', 'gallery']) {
                await plainPage.locator(`a[href="#${id}"]`).click();
                await plainPage.waitForURL(url.href + '#' + id);
                assert.ok(await plainPage.locator('#' + id).evaluate(el => el.getBoundingClientRect().top < innerHeight));
            }
            const first = plainPage.locator('.gallery-item').first();
            const href = await first.getAttribute('href');
            await first.click();
            assert.equal(new URL(plainPage.url()).pathname, href);
            await plainPage.locator('img').evaluate(img => img.decode());
        }
        console.log('PASS responsive header, section links and full images without JavaScript');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
