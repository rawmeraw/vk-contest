/* VK Bridge для мини-аппа: инициализация + тёмная тема из клиента VK.
   Вне VK (обычный браузер) bridge просто не загрузится — страница
   работает и без него, тема берётся из prefers-color-scheme. */
(function () {
    'use strict';
    var bridge = window.vkBridge;
    if (!bridge) return;

    function applyAppearance(cfg) {
        var app = cfg && (cfg.appearance || cfg.scheme);
        if (app) {
            document.documentElement.setAttribute('data-vk-appearance', app);
        }
    }

    try {
        bridge.send('VKWebAppInit');
        bridge.send('VKWebAppGetConfig').then(applyAppearance).catch(function () {});
        if (bridge.subscribe) {
            bridge.subscribe('VKWebAppUpdateConfig', function (e) {
                applyAppearance(e && e.detail);
            });
        }
    } catch (e) { /* мост недоступен — живём на CSS-теме */ }
})();
