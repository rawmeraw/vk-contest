/* VK Bridge для мини-аппа: инициализация + тема из клиента VK.
   data-vk-appearance выставляется ВСЕГДА: внутри VK — из конфига моста,
   вне VK — из prefers-color-scheme (и следим за её сменой). Поэтому
   весь тёмный стиль в mini.css висит на одном селекторе
   html[data-vk-appearance="dark"]. */
(function () {
    'use strict';
    var root = document.documentElement;

    function setAppearance(app) {
        if (app) root.setAttribute('data-vk-appearance', app);
    }

    var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function applySystem() {
        if (mq) setAppearance(mq.matches ? 'dark' : 'light');
    }
    if (mq) {
        if (mq.addEventListener) mq.addEventListener('change', applySystem);
        else if (mq.addListener) mq.addListener(applySystem);
    }
    applySystem();

    var bridge = window.vkBridge;
    if (!bridge) return;

    try {
        bridge.send('VKWebAppInit');
        bridge.send('VKWebAppGetConfig').then(function (cfg) {
            var app = cfg && (cfg.appearance || cfg.scheme);
            if (app) setAppearance(app);
        }).catch(function () {});
        if (bridge.subscribe) {
            bridge.subscribe('VKWebAppUpdateConfig', function (e) {
                var app = e && e.detail && (e.detail.appearance || e.detail.scheme);
                if (app) setAppearance(app);
            });
        }
    } catch (e) { /* мост недоступен — остаётся системная тема */ }
})();
