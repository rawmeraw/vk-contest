/* Мини-апп «Розыгрыши VK» (GitHub Pages): вся логика — клиентская,
   данные тянет с https://permlive.ru/contest/* (data-*-url на форме).
   Адаптировано из static/js/contest.js: без PJAX и серверного фолбэка. */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    /* Спиннер поверх страницы на время загрузки участников/розыгрыша. */
    function showSpinner(text) {
        hideSpinner();
        var el = document.createElement('div');
        el.className = 'contest-spinner';
        el.id = 'contest-spinner';
        el.innerHTML = '<div class="contest-spinner__box">'
            + '<span class="contest-spinner__ring"></span>'
            + '<span class="contest-spinner__text"></span></div>';
        el.querySelector('.contest-spinner__text').textContent = text || 'Загружаем…';
        document.body.appendChild(el);
        return el;
    }
    function hideSpinner() {
        var el = document.getElementById('contest-spinner');
        if (el) el.remove();
    }
    function setSpinnerText(text) {
        var el = document.querySelector('#contest-spinner .contest-spinner__text');
        if (el) el.textContent = text;
    }

    /* «Скрембл» имён победителей: буквы мигают случайными символами
       и собираются в имя слева направо — читается как честный рандом. */
    function scrambleNames(boxEl) {
        if (window.matchMedia
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        var glyphs = '█▓▒░<>/\\|=+*#%@!?';
        boxEl.querySelectorAll('.contest-winner__name').forEach(function (el, idx) {
            var final = el.textContent;
            setTimeout(function () {
                var step = 0;
                var total = 16;
                var timer = setInterval(function () {
                    step++;
                    var reveal = step / total;
                    el.textContent = final.split('').map(function (ch, pos) {
                        if (ch === ' ' || pos / final.length < reveal - 0.15) return ch;
                        return glyphs[(Math.random() * glyphs.length) | 0];
                    }).join('');
                    if (step >= total) {
                        clearInterval(timer);
                        el.textContent = final;
                    }
                }, 30);
            }, 140 * idx);
        });
    }

    /* Русское склонение: pluralRu(5,'участник','участника','участников'). */
    function pluralRu(n, one, few, many) {
        var m = Math.abs(n) % 100;
        var d = m % 10;
        if (m > 10 && m < 20) return many;
        if (d > 1 && d < 5) return few;
        if (d === 1) return one;
        return many;
    }

    /* Чипы условий на карточке победителя: только выбранные в розыгрыше,
       все зелёные — победитель по построению выполнил все условия. */
    var CONTEST_CHIP_LABELS = {
        like: 'Лайк', repost: 'Репост на свою страницу', pin: 'Закреплённый репост',
        comment: 'Комментарий', messages: 'ЛС открыты', profile_public: 'Профиль публичный'
    };
    function winnerChipsHtml(data) {
        // Источники условий: data.selected от сервера + реально
        // отмеченные галочки (на случай расхождения — показываем все).
        var keys = {};
        ((data && data.selected) || []).forEach(function (k) { keys[k] = 1; });
        var formEl = document.getElementById('contest-form');
        if (formEl) {
            formEl.querySelectorAll('input[name="conditions"]:checked')
                .forEach(function (b) { keys[b.value] = 1; });
        }
        var selected = Object.keys(keys);
        var word = data && data.comment_word ? ' «' + data.comment_word + '»' : '';
        return selected.map(function (k) {
            var label = CONTEST_CHIP_LABELS[k] || k;
            if (k === 'comment' && word) label += word;
            return '<span class="contest-winner__check contest-winner__check--yes">✓ ' + esc(label) + '</span>';
        }).join('');
    }

    function init() {
        var winners = document.getElementById('contest-winners');
        var button = document.getElementById('contest-submit');
        var form = document.getElementById('contest-form');
        if (!winners || !button) return;

        // После розыгрыша пост заново не показываем (шаблон прячет превью
        // при result) — фокус и скролл сразу на плашку победителей.
        var resultBox = document.getElementById('contest-result');
        if (resultBox && !resultBox.hidden && !resultBox.dataset.focused) {
            resultBox.dataset.focused = '1';
            try {
                resultBox.focus({ preventScroll: true });
                resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } catch (e) {
                resultBox.scrollIntoView();
            }
        }

        // Блок подписок биндится до раннего return: на PJAX-реините
        // contestBound уже стоит, а победители в #contest-result есть.
        bindSubs();
        bindPrizes();

        function update() {
            var count = parseInt(winners.value, 10);
            if (!isFinite(count) || count < 1) count = 1;
            button.textContent = count === 1
                ? 'Определить победителя'
                : 'Определить победителей';
        }

        if (winners.dataset.contestBound) {
            update();
            bindPreview();
            return;
        }
        winners.dataset.contestBound = '1';
        winners.addEventListener('input', update);
        winners.addEventListener('change', update);
        update();

        if (form && !form.dataset.loaderBound) {
            form.dataset.loaderBound = '1';
            form.addEventListener('submit', function () {
                if (window.PillsLoader) window.PillsLoader.show();
                button.disabled = true;
                button.setAttribute('aria-busy', 'true');
            });
        }
        bindPreview();
    }

    /* Живое превью: когда ссылку вставили/доклеили целиком, сразу
       подгружаем текст записи и первую фотографию, чтобы было видно,
       что выбрана именно та запись розыгрыша. */
    function bindPreview() {
        var linkInput = document.getElementById('contest-link');
        var form = document.getElementById('contest-form');
        var box = document.getElementById('contest-live-preview');
        if (!linkInput || !form || form.dataset.previewBound) return;
        form.dataset.previewBound = '1';

        var errEl = document.getElementById('contest-live-error');
        var csrfInput = form.querySelector('input[name="csrfmiddlewaretoken"]');
        var previewUrl = form.dataset.previewUrl || '/contest/preview/';
        var timer = null;
        var lastFetched = '';
        var controller = null;

        function looksLikeWallLink(value) {
            return /wall(-?\d+)_(\d+)/.test(value || '');
        }

        function showError(text) {
            if (!errEl) return;
            errEl.textContent = text || '';
            errEl.hidden = !text;
        }

        function render(d) {
            var p = d.preview || {};
            var set = function (id, text) {
                var el = document.getElementById(id);
                if (el) el.textContent = text == null ? '' : String(text);
            };
            set('contest-live-likes', p.likes_count);
            set('contest-live-reposts', p.reposts_count);
            set('contest-live-comments', p.comments_count);
            set('contest-live-date', p.date);
            var author = document.getElementById('contest-live-author');
            if (author) {
                author.textContent = p.author_name || 'Запись ВКонтакте';
                author.href = p.author_url || p.url || '#';
            }
            var open = document.getElementById('contest-live-open');
            if (open) open.href = p.url || '#';
            lastPreviewUrl = p.url || '';
            var textEl = document.getElementById('contest-live-text');
            if (textEl) textEl.innerHTML = p.text_html || '';
            var photoLink = document.getElementById('contest-live-photo-link');
            var photo = document.getElementById('contest-live-photo');
            if (photoLink && photo) {
                if (p.photo_url) {
                    photo.src = p.photo_url;
                    photo.style.display = '';
                    photoLink.href = p.photo_href || p.url || '#';
                    photoLink.hidden = false;
                } else {
                    photoLink.hidden = true;
                    photo.removeAttribute('src');
                }
            }
            if (box) box.hidden = false;
            // Если пользователь ещё ничего не отметил — подставим
            // распознанные из текста условия (как делает сервер при
            // пустой форме), чтобы было видно по галочкам.
            var boxes = form.querySelectorAll('input[name="conditions"]');
            var anyChecked = false;
            boxes.forEach(function (b) { if (b.checked) anyChecked = true; });
            if (!anyChecked && d.detected) {
                boxes.forEach(function (b) {
                    if (d.detected.indexOf(b.value) !== -1) b.checked = true;
                });
            }
            syncSubmenus();
            // Участники грузятся в фоне следом за превью: дальше розыгрыш
            // локальный (sessionStorage этой вкладки), без сервера и БД.
            loadParticipants().catch(function () {});
        }

        function fetchPreview() {
            var link = (linkInput.value || '').trim();
            if (!looksLikeWallLink(link)) {
                if (box) box.hidden = true;
                showError('');
                lastFetched = '';
                return;
            }
            if (link === lastFetched) return;
            lastFetched = link;
            showError('');
            if (window.PillsLoader) window.PillsLoader.show();
            if (controller && controller.abort) {
                try { controller.abort(); } catch (e) {}
            }
            controller = ('AbortController' in window) ? new AbortController() : null;
            var body = new URLSearchParams();
            body.set('link', link);
            if (csrfInput) body.set('csrfmiddlewaretoken', csrfInput.value);
            fetch(previewUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'fetch' },
                body: body,
                signal: controller ? controller.signal : undefined
            }).then(function (r) {
                return r.json().catch(function () { return { ok: false, error: 'Пустой ответ сервера.' }; })
                    .then(function (d) { return { status: r.status, d: d }; });
            }).then(function (res) {
                if (window.PillsLoader) window.PillsLoader.hide();
                if (linkInput.value.trim() !== link) return;
                if (res.d && res.d.ok) {
                    render(res.d);
                } else {
                    if (box) box.hidden = true;
                    showError((res.d && res.d.error) || 'Не удалось загрузить эту запись. Проверьте ссылку.');
                }
            }).catch(function () {
                if (window.PillsLoader) window.PillsLoader.hide();
            });
        }

        // --- Локальный розыгрыш: участники один раз с сервера, дальше
        // всё в sessionStorage вкладки (не синхронизируется между
        // пользователями, в БД ничего не пишется). ---
        var memStore = {};
        var inflight = {};
        var lastPreviewUrl = '';

        function storeGet(k) {
            try { var v = sessionStorage.getItem(k); return v == null ? (memStore[k] || null) : v; }
            catch (e) { return memStore[k] || null; }
        }
        function storeSet(k, v) {
            memStore[k] = v;
            try { sessionStorage.setItem(k, v); } catch (e) {}
        }
        function checkedConditions() {
            var vals = [];
            form.querySelectorAll('input[name="conditions"]:checked').forEach(function (b) { vals.push(b.value); });
            vals.sort();
            return vals;
        }
        function syncSubmenus() {
            var pinWrap = document.getElementById('contest-pin-option');
            var rep = form.querySelector('input[name="conditions"][value="repost"]');
            if (pinWrap && rep) {
                pinWrap.hidden = !rep.checked;
                if (!rep.checked) {
                    var pinBox = document.getElementById('contest-pin');
                    if (pinBox) pinBox.checked = false;
                }
            }
            var comWrap = document.getElementById('contest-comment-options');
            var com = form.querySelector('input[name="conditions"][value="comment"]');
            if (comWrap && com) comWrap.hidden = !com.checked;
        }
        function commentFilter() {
            var commentChecked = !!form.querySelector('input[name="conditions"][value="comment"]:checked');
            var w = document.getElementById('contest-comment-word');
            var n = document.getElementById('contest-comment-minlen');
            var minLen = commentChecked && n ? (parseInt(n.value, 10) || 0) : 0;
            return {
                word: commentChecked && w ? w.value.trim() : '',
                minLen: Math.max(0, Math.min(2000, minLen))
            };
        }
        function loadParticipants() {
            var link = (linkInput.value || '').trim();
            if (!looksLikeWallLink(link)) return Promise.reject(new Error('bad link'));
            var conds = checkedConditions();
            var cf = commentFilter();
            var key = link + '|' + (conds.length ? conds.join(',') : 'auto')
                + '|cw=' + encodeURIComponent(cf.word) + '|cl=' + cf.minLen;
            // Версия кэша v3: TTL 10 минут — свежие лайки/комменты
            // подхватываются, при этом повторные заходы не ждут VK.
            var cacheKey = 'contest:participants:v3:' + key;
            var cached = storeGet(cacheKey);
            if (cached) {
                try {
                    var env = JSON.parse(cached);
                    if (env && env.d && (Date.now() - (env.t || 0)) < 600000) {
                        renderParticipants(env.d);
                        return Promise.resolve(env.d);
                    }
                } catch (e) {}
            }
            if (inflight[key]) return inflight[key];
            var body = new URLSearchParams();
            body.set('link', link);
            conds.forEach(function (v) { body.append('conditions', v); });
            if (cf.word) body.set('comment_word', cf.word);
            if (cf.minLen) body.set('comment_min_len', String(cf.minLen));
            var csrfInput = form.querySelector('input[name="csrfmiddlewaretoken"]');
            if (csrfInput) body.set('csrfmiddlewaretoken', csrfInput.value);
            var url = form.dataset.participantsUrl || '/contest/participants/';
            var p = fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' }, body: body })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    if (!d.ok) throw new Error(d.error || 'participants failed');
                    storeSet(cacheKey, JSON.stringify({ t: Date.now(), d: d }));
                    renderParticipants(d);
                    return d;
                })
                .finally(function () { delete inflight[key]; });
            inflight[key] = p;
            return p;
        }
        function randInt(max) {
            if (!window.crypto || !window.crypto.getRandomValues) {
                return Math.floor(Math.random() * max);
            }
            var limit = Math.floor(4294967296 / max) * max;
            var buf = new Uint32Array(1);
            var x = 0;
            do { window.crypto.getRandomValues(buf); x = buf[0]; } while (x >= limit);
            return x % max;
        }
        function cryptoSample(arr, count) {
            var a = arr.slice();
            var n = a.length;
            var take = Math.max(0, Math.min(count, n));
            for (var i = n - 1; i >= n - take; i--) {
                var j = randInt(i + 1);
                var t = a[i]; a[i] = a[j]; a[j] = t;
            }
            return a.slice(n - take);
        }
        function loadProfiles() {
            try { return JSON.parse(storeGet('contest:profiles:v2') || '{}'); }
            catch (e) { return {}; }
        }
        function saveProfiles(profiles) {
            storeSet('contest:profiles:v2', JSON.stringify(profiles));
        }
        function placeholderProfile(id, sets) {
            var inRepost = null;
            if (sets && sets.repost) inRepost = sets.repost.indexOf(id) !== -1;
            return {
                id: id, name: 'id' + id, url: 'https://vk.com/id' + id, photo: '',
                dm_status: 'unknown', dm_label: 'ЛС не проверены',
                repost_status: inRepost === null ? 'unknown' : (inRepost ? 'yes' : 'no'),
                repost_label: inRepost === null ? 'Репост не проверен' : (inRepost ? 'Репост на странице' : 'Репоста нет')
            };
        }
        // id победителей последнего розыгрыша — для подсветки в таблице участников.
        var lastWinnerIds = new Set();
        // Данные участников из /contest/names/ (имя + флаги ЛС/публичности)
        // — кэшируются в sessionStorage; старый кэш имён подмешиваем.
        var knownUsers = (function () {
            var m = {};
            try {
                var legacy = JSON.parse(storeGet('contest:names:v1') || '{}');
                Object.keys(legacy).forEach(function (k) { m[k] = { name: legacy[k] }; });
            } catch (e) {}
            try {
                var u = JSON.parse(storeGet('contest:users:v1') || '{}');
                Object.keys(u).forEach(function (k) { m[k] = u[k]; });
            } catch (e) {}
            return m;
        })();
        // Таблица участников видна только после нажатия «Определить
        // победителей»: до этого данные грузятся в фоне молча.
        var participantsVisible = false;
        // Контексты последней отрисовки таблицы — для точечных
        // обновлений ячеек при догрузке имён/флагов.
        var lastTable = null;
        function renderResult(data, winners, candidatesCount, requested) {
            var boxEl = document.getElementById('contest-result');
            if (!boxEl) return;
            var chosen = winners.length;
            var multi = chosen > 1;
            var html = '<div class="contest-result__head">'
                + '<h2 class="contest-section-title">Победители</h2>'
                + '<span class="contest-result__meta">выбрано ' + chosen + ' из ' + candidatesCount + ' участников</span></div>';
            if (chosen < requested) {
                html += '<p class="contest-hint">Участников, выполнивших условия, меньше, чем призов — победили все.</p>';
            }
            if (winners.length) {
                html += '<div class="contest-winners">';
                winners.forEach(function (w) {
                    var medal = '';
                    if (chosen >= 3) {
                        if (w.place === 1) medal = '🥇 ';
                        else if (w.place === 2) medal = '🥈 ';
                        else if (w.place === 3) medal = '🥉 ';
                    }
                    html += '<a class="contest-winner" href="' + esc(w.url || '#') + '" data-user-id="' + w.id + '" target="_blank" rel="noopener noreferrer">';
                    if (multi) {
                        html += '<span class="contest-winner__place contest-winner__place--' + w.place + '">' + medal + w.place + ' место</span>';
                    }
                    if (w.photo) {
                        html += '<img class="contest-winner__avatar" src="' + esc(w.photo) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">';
                    }
                    html += '<span class="contest-winner__body">'
                        + '<span class="contest-winner__name">' + esc(w.name || ('id' + w.id)) + '</span>'
                        + '<span class="contest-winner__id">id' + w.id + '</span>'
                        + '<span class="contest-winner__checks">' + winnerChipsHtml(data) + '</span>'
                        + (w.prize ? '<span class="contest-winner__prize">' + esc(w.prize) + '</span>' : '')
                        + '</span></a>';
                });
                html += '</div>';
            } else {
                html += '<p class="contest-empty">Нет участников, выполнивших выбранные условия.</p>';
            }
            var labels = { like: 'Лайк', repost: 'Репост на свою страницу', comment: 'Комментарий', pin: 'Закреплённый репост', messages: 'Личные сообщения открыты', profile_public: 'Профиль публичный' };
            html += '<div class="contest-stats">';
            (data.selected || []).forEach(function (k) {
                html += '<div class="contest-stats__item"><span class="contest-stats__label">' + esc(labels[k] || k) + '</span>'
                    + '<span class="contest-stats__count">' + ((data.stats || {})[k] || 0) + '</span></div>';
            });
            html += '<div class="contest-stats__item contest-stats__item--total"><span class="contest-stats__label">Итоговый пул</span>'
                + '<span class="contest-stats__count">' + candidatesCount + '</span></div></div>';
            boxEl.innerHTML = html;
            boxEl.hidden = false;
            scrambleNames(boxEl);
            lastWinnerIds = new Set(winners.map(function (w) { return w.id; }));
            renderParticipants(data);
            boxEl.dataset.focused = '1';
            try {
                boxEl.focus({ preventScroll: true });
                boxEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } catch (e) { boxEl.scrollIntoView(); }
        }
        /* Таблица всех участников: строка на каждого, кто совершил хоть
           одно выбранное действие; колонки — все условия розыгрыша.
           «ЛС» и «публичный профиль» для прошедших пул — «✓», для
           остальных подставляются по мере догрузки /contest/names/. */
        function tableCellState(key, id) {
            var t = lastTable;
            if (!t) return 'unknown';
            if (key === 'like' || key === 'repost' || key === 'comment' || key === 'pin') {
                return (t.setMap[key] && t.setMap[key][id]) ? 'yes' : 'no';
            }
            if (t.candSet[id]) return 'yes';
            var rec = knownUsers[String(id)];
            var v = rec ? (key === 'messages' ? rec.dm : rec.pub) : null;
            return v == null ? 'unknown' : (v ? 'yes' : 'no');
        }
        function renderParticipants(data) {
            var sec = document.getElementById('contest-participants');
            var bodyEl = document.getElementById('contest-participants-body');
            var headRow = sec && sec.querySelector('.contest-participants__head-row');
            var meta = document.getElementById('contest-participants-meta');
            if (!sec || !bodyEl || !data || !data.ok) return;
            var sets = data.sets || {};
            var selected = data.selected || [];
            var isAction = function (k) {
                return k === 'like' || k === 'repost' || k === 'comment' || k === 'pin';
            };
            var cols = selected.map(function (k) {
                var label = CONTEST_CHIP_LABELS[k] || k;
                if (k === 'comment' && data.comment_word) label += ' «' + data.comment_word + '»';
                return { key: k, label: label };
            });
            var setMap = {};
            cols.forEach(function (c) {
                if (!isAction(c.key)) return;
                var m = {};
                (sets[c.key] || []).forEach(function (id) { m[id] = 1; });
                setMap[c.key] = m;
            });
            var candSet = {};
            (data.candidates || []).forEach(function (id) { candSet[id] = 1; });
            lastTable = { setMap: setMap, candSet: candSet };
            var union = {};
            var ids = [];
            cols.forEach(function (c) {
                if (!isAction(c.key)) return;
                (sets[c.key] || []).forEach(function (id) {
                    if (!union[id]) { union[id] = 1; ids.push(id); }
                });
            });
            ids.sort(function (a, b) { return a - b; });
            var CAP = 5000;
            var shown = ids.slice(0, CAP);
            if (headRow) {
                headRow.innerHTML = '<th>Участник</th>'
                    + cols.map(function (c) { return '<th>' + esc(c.label) + '</th>'; }).join('');
            }
            var winners = lastWinnerIds || new Set();
            var hasWinners = typeof winners.has === 'function';
            var needDm = cols.some(function (c) { return c.key === 'messages'; });
            var needPub = cols.some(function (c) { return c.key === 'profile_public'; });
            var missingInfo = [];
            var html = '';
            shown.forEach(function (id) {
                var isW = hasWinners && winners.has(id);
                var rec = knownUsers[String(id)];
                var needName = !rec || !rec.name;
                var needCheck = (needDm && rec && rec.dm == null && !candSet[id])
                    || (needPub && rec && rec.pub == null && !candSet[id]);
                if (needName || (!rec && (needDm || needPub)) || needCheck) {
                    missingInfo.push(id);
                }
                html += '<tr' + (isW ? ' class="contest-participants__row--winner"' : '') + '>'
                    + '<td class="contest-participants__id" data-uid="' + id + '">'
                    + (isW ? '★ ' : '') + esc((rec && rec.name) || ('id' + id)) + '</td>';
                cols.forEach(function (c) {
                    var st = tableCellState(c.key, id);
                    html += '<td class="contest-participants__cell contest-participants__cell--' + st + '"'
                        + ' data-uid="' + id + '" data-cond="' + c.key + '">'
                        + (st === 'yes' ? '✓' : (st === 'no' ? '—' : '?')) + '</td>';
                });
                html += '</tr>';
            });
            bodyEl.innerHTML = html;
            if (meta) {
                meta.textContent = 'Всего ' + ids.length + ' '
                    + pluralRu(ids.length, 'участник', 'участника', 'участников');
            }
            sec.hidden = !participantsVisible;
            if (missingInfo.length) loadUserInfo(missingInfo);
        }
        /* Имена и флаги участников догружаются отдельным эндпоинтом
           чанками — таблица сначала показывает id и «?», потом
           значения подменяются по мере ответов. */
        function loadUserInfo(ids) {
            var url = form.dataset.namesUrl || '/contest/names/';
            var chunks = [];
            for (var i = 0; i < ids.length; i += 900) chunks.push(ids.slice(i, i + 900));
            var idx = 0;
            function worker() {
                if (idx >= chunks.length) return;
                var chunk = chunks[idx++];
                var body = new URLSearchParams();
                chunk.forEach(function (id) { body.append('ids', id); });
                fetch(url, {
                    method: 'POST', credentials: 'same-origin',
                    headers: { 'X-Requested-With': 'fetch' }, body: body
                }).then(function (r) { return r.json(); })
                    .then(function (d) {
                        if (d && d.ok && d.users) {
                            var touched = false;
                            Object.keys(d.users).forEach(function (k) {
                                knownUsers[k] = d.users[k];
                                touched = true;
                            });
                            if (touched) {
                                try { storeSet('contest:users:v1', JSON.stringify(knownUsers)); } catch (e) {}
                                applyUserInfo(d.users);
                            }
                        }
                    })
                    .catch(function () {})
                    .then(worker);
            }
            worker();
            worker();
        }
        function applyUserInfo(users) {
            var sec = document.getElementById('contest-participants');
            if (!sec) return;
            sec.querySelectorAll('td[data-uid]').forEach(function (el) {
                var uid = Number(el.getAttribute('data-uid'));
                var rec = users[String(uid)];
                if (!rec) return;
                var cond = el.getAttribute('data-cond');
                if (!cond) {
                    var star = (lastWinnerIds && lastWinnerIds.has(uid)) ? '★ ' : '';
                    el.textContent = star + (rec.name || ('id' + uid));
                    return;
                }
                var st = tableCellState(cond, uid);
                el.setAttribute('class', 'contest-participants__cell contest-participants__cell--' + st);
                el.textContent = st === 'yes' ? '✓' : (st === 'no' ? '—' : '?');
            });
        }
        // Фейерверк откладываем до finishLoading: запускаем только когда
        // спиннер уже снят и победители показаны с финальными данными.
        var celebratePending = false;
        function drawLocal(data) {
            var winnersInput = document.getElementById('contest-winners');
            var requested = winnersInput ? parseInt(winnersInput.value, 10) : 1;
            if (!isFinite(requested) || requested < 1) requested = 1;
            requested = Math.min(100, requested);
            var candArr = poolFromData(data);
            var sets = (data && data.sets) || {};
            var ids = cryptoSample(candArr, requested);
            var profiles = loadProfiles();
            var missing = ids.filter(function (id) { return !profiles[id]; });
            var finish = function () {
                var prizes = collectPrizes();
                lastPrizeById = {};
                var winners = ids.map(function (id, idx) {
                    var w = profiles[id] || placeholderProfile(id, sets);
                    w.place = idx + 1;
                    w.prize = prizes[idx] || '';
                    if (w.prize) lastPrizeById[w.id] = w.prize;
                    return w;
                });
                renderResult(data, winners, candArr.length, requested);
            };
            // Рисуем сразу с заглушками-профилями: имена/фото победителей
            // догружаются отдельным запросом и перерисовывают карточки.
            finish();
            if (!missing.length) {
                celebratePending = ids.length > 0;
                return Promise.resolve();
            }
            var body = new URLSearchParams();
            body.set('owner_id', data.owner_id);
            body.set('post_id', data.post_id);
            missing.forEach(function (id) { body.append('ids', id); });
            if (sets.repost) {
                body.set('repost_loaded', '1');
                var repostSet = new Set(sets.repost);
                missing.forEach(function (id) { if (repostSet.has(id)) body.append('repost_known', id); });
            }
            var csrfInput2 = form.querySelector('input[name="csrfmiddlewaretoken"]');
            if (csrfInput2) body.set('csrfmiddlewaretoken', csrfInput2.value);
            var url = form.dataset.winnerInfoUrl || '/contest/winner-info/';
            return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' }, body: body })
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    if (d.ok && d.winners) {
                        d.winners.forEach(function (w) { profiles[w.id] = w; });
                        saveProfiles(profiles);
                    }
                })
                .catch(function () {})
                .then(function () {
                    finish();
                    celebratePending = ids.length > 0;
                });
        }
        function finishLoading() {
            if (window.PillsLoader) window.PillsLoader.hide();
            hideSpinner();
            if (celebratePending) {
                celebratePending = false;
                celebrate();
            }
            var b = document.getElementById('contest-submit');
            if (b) { b.disabled = false; b.removeAttribute('aria-busy'); }
        }

        form.querySelectorAll('input[name="conditions"]').forEach(function (b) {
            b.addEventListener('change', function () {
                syncSubmenus();
                if (looksLikeWallLink(linkInput.value)) loadParticipants().catch(function () {});
            });
        });
        ['contest-comment-word', 'contest-comment-minlen'].forEach(function (id) {
            var el = document.getElementById(id);
            if (!el || el.dataset.bound) return;
            el.dataset.bound = '1';
            var t2 = null;
            el.addEventListener('input', function () {
                clearTimeout(t2);
                t2 = setTimeout(function () {
                    if (looksLikeWallLink(linkInput.value)
                        && form.querySelector('input[name="conditions"][value="comment"]:checked')) {
                        loadParticipants().catch(function () {});
                    }
                }, 700);
            });
        });
        if (!form.dataset.localDrawBound) {
            form.dataset.localDrawBound = '1';
            form.addEventListener('submit', function (e) {
                var link = (linkInput.value || '').trim();
                if (!looksLikeWallLink(link)) {
                    e.preventDefault();
                    showError('Вставьте ссылку на запись ВКонтакте вида vk.com/wall-123_456.');
                    return;
                }
                e.preventDefault();
                participantsVisible = true;
                if (window.PillsLoader) window.PillsLoader.show();
                else showSpinner('Загружаем участников…');
                loadParticipants()
                    .then(function (data) {
                        if (!window.PillsLoader) setSpinnerText('Выбираем победителей…');
                        var drawn = drawLocal(data);
                        runSubsCheck(data);
                        return Promise.resolve(drawn);
                    })
                    .then(function () { finishLoading(); })
                    .catch(function () {
                        finishLoading();
                        showError('Не удалось загрузить участников. Проверьте ссылку и попробуйте ещё раз.');
                    });
            });
        }

        linkInput.addEventListener('input', function () {
            clearTimeout(timer);
            timer = setTimeout(fetchPreview, 700);
        });
        linkInput.addEventListener('change', fetchPreview);
        // Ссылка уже стоит в поле (например, вернулись «назад» в PJAX).
        if (box && looksLikeWallLink(linkInput.value)) fetchPreview();
    }

    /* Призы победителей: опциональные поля по числу призов. Заполнен
       только первый — считается общим призом для всех. */
    var lastPrizeById = {};

    function prizesEnabled() {
        var el = document.getElementById('contest-prizes-enable');
        return !!(el && el.checked);
    }

    function collectPrizes() {
        if (!prizesEnabled()) return [];
        var vals = [];
        document.querySelectorAll('#contest-prizes-list .contest-prize')
            .forEach(function (i) { vals.push((i.value || '').trim()); });
        if (vals.length && vals[0]
                && vals.slice(1).every(function (v) { return !v; })) {
            for (var i = 1; i < vals.length; i++) vals[i] = vals[0];
        }
        return vals;
    }

    function syncPrizeInputs() {
        var list = document.getElementById('contest-prizes-list');
        var winnersEl = document.getElementById('contest-winners');
        if (!list) return;
        var n = winnersEl ? (parseInt(winnersEl.value, 10) || 1) : 1;
        n = Math.max(1, Math.min(100, n));
        var desc = document.getElementById('contest-prizes-desc');
        if (desc) {
            desc.textContent = n > 1
                ? 'Если приз одинаковый — можно написать только первому победителю'
                : 'Укажите приз победителю';
        }
        while (list.children.length > n) list.lastChild.remove();
        while (list.children.length < n) {
            var idx = list.children.length + 1;
            var row = document.createElement('div');
            row.className = 'contest-prizes__row';
            var place = document.createElement('span');
            place.className = 'contest-prizes__place';
            place.textContent = idx + ' место';
            var input = document.createElement('input');
            input.type = 'text';
            input.className = 'contest-input contest-prize';
            input.placeholder = 'Приз (необязательно)';
            input.maxLength = 80;
            row.appendChild(place);
            row.appendChild(input);
            list.appendChild(row);
        }
        list.querySelectorAll('.contest-prizes__row').forEach(function (row, i) {
            row.querySelector('.contest-prizes__place').textContent = (i + 1) + ' место';
        });
    }

    function bindPrizes() {
        var enable = document.getElementById('contest-prizes-enable');
        var body = document.getElementById('contest-prizes-body');
        var winnersEl = document.getElementById('contest-winners');
        if (!enable || !body || enable.dataset.bound) return;
        enable.dataset.bound = '1';
        enable.addEventListener('change', function () {
            body.hidden = !enable.checked;
            if (enable.checked) syncPrizeInputs();
        });
        if (winnersEl && !winnersEl.dataset.prizeBound) {
            winnersEl.dataset.prizeBound = '1';
            winnersEl.addEventListener('input', syncPrizeInputs);
            winnersEl.addEventListener('change', syncPrizeInputs);
        }
        syncPrizeInputs();
        if (enable.checked) syncPrizeInputs();
    }

    /* Фейерверк над страницей при выборе победителей. */
    function celebrate() {
        if (window.matchMedia
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        var canvas = document.createElement('canvas');
        canvas.className = 'contest-fx';
        document.body.appendChild(canvas);
        var ctx = canvas.getContext('2d');
        var dpr = window.devicePixelRatio || 1;
        var W = window.innerWidth, H = window.innerHeight;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        ctx.scale(dpr, dpr);
        var parts = [];
        var colors = ['#e14425', '#f5b301', '#4a90d9', '#7bc47f', '#ffd166'];
        function boom(x, y) {
            for (var i = 0; i < 90; i++) {
                var a = Math.random() * Math.PI * 2;
                var sp = 1.5 + Math.random() * 4.5;
                parts.push({
                    x: x, y: y,
                    vx: Math.cos(a) * sp,
                    vy: Math.sin(a) * sp - 1,
                    life: 1,
                    decay: 0.008 + Math.random() * 0.012,
                    color: colors[(Math.random() * colors.length) | 0],
                    size: 1.5 + Math.random() * 2.5
                });
            }
        }
        var launched = 0;
        var timer = setInterval(function () {
            launched++;
            boom(W * (0.12 + Math.random() * 0.76),
                 H * (0.12 + Math.random() * 0.4));
            if (launched >= 6) clearInterval(timer);
        }, 320);
        function frame() {
            ctx.clearRect(0, 0, W, H);
            var alive = false;
            for (var i = parts.length - 1; i >= 0; i--) {
                var p = parts[i];
                p.x += p.vx;
                p.y += p.vy;
                p.vy += 0.045;
                p.vx *= 0.985;
                p.life -= p.decay;
                if (p.life <= 0) { parts.splice(i, 1); continue; }
                alive = true;
                ctx.globalAlpha = Math.max(0, p.life);
                ctx.fillStyle = p.color;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size * p.life + 0.4, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
            if (alive || launched < 6) {
                requestAnimationFrame(frame);
            } else {
                canvas.remove();
            }
        }
        requestAnimationFrame(frame);
        setTimeout(function () { if (canvas.parentNode) canvas.remove(); }, 8000);
    }

    /* Проверка подписки на паблики или события — часть того же «Определить
       победителей»: редактор пабликов живёт в форме, а после локального
       розыгрыша runSubsCheck гоняет по ВСЕМ участникам, выполнившим
       условия (тот же data, что у drawLocal — без повторной загрузки). */
    var MAX_SUBS_USERS = 2000;

    function subsElements() {
        return {
            enable: document.getElementById('contest-subs-enable'),
            body: document.getElementById('contest-subs-body'),
            groupsBox: document.getElementById('contest-subs-groups'),
            addBtn: document.getElementById('contest-subs-add'),
            section: document.getElementById('contest-subs'),
            out: document.getElementById('contest-subs-out'),
            form: document.getElementById('contest-form')
        };
    }

    /* Итоговый пул участников: сервер отдаёт data.candidates уже с
       фильтрами (pin, открытые ЛС); для старых ответов без списка —
       пересечение множеств по выбранным условиям. */
    function poolFromData(data) {
        if (data && Array.isArray(data.candidates)) return data.candidates.slice();
        var sets = (data && data.sets) || {};
        var cand = null;
        ((data && data.selected) || []).forEach(function (k) {
            var s = sets[k];
            if (!s) return;
            var set = new Set(s);
            if (cand === null) { cand = set; }
            else { cand = new Set(Array.from(cand).filter(function (x) { return set.has(x); })); }
        });
        return cand ? Array.from(cand) : [];
    }

    function candidatesFromData(data) {
        return poolFromData(data);
    }

    function runSubsCheck(data) {
        var el = subsElements();
        if (!el.enable || !el.enable.checked || !el.out || !el.groupsBox) return;
        var links = [];
        el.groupsBox.querySelectorAll('.contest-subs__group').forEach(function (i) {
            var v = (i.value || '').trim();
            if (v) links.push(v);
        });
        links = links.join('\n');
        if (!links) {
            el.section.hidden = false;
            el.out.innerHTML = '<p class="contest-hint">Подписка на паблики включена, но паблики не добавлены.</p>';
            return;
        }
        var ids = candidatesFromData(data);
        el.section.hidden = false;
        if (!ids.length) {
            el.out.innerHTML = '<p class="contest-hint">Нет участников по отмеченным условиям.</p>';
            return;
        }
        var total = ids.length;
        if (total > MAX_SUBS_USERS) ids = ids.slice(0, MAX_SUBS_USERS);
        el.out.innerHTML = '<p class="contest-hint">Проверяем подписки: ' + ids.length
            + ' участник(ов) × ' + links.split('\n').length + ' паблик(ов)…</p>';
        var bodyParams = new URLSearchParams();
        bodyParams.set('links', links);
        ids.forEach(function (id) { bodyParams.append('ids', id); });
        var csrfInput = el.form.querySelector('input[name="csrfmiddlewaretoken"]');
        if (csrfInput) bodyParams.set('csrfmiddlewaretoken', csrfInput.value);
        var url = (el.form.dataset && el.form.dataset.subsUrl) || '/contest/subscriptions/';
        fetch(url, {
            method: 'POST', credentials: 'same-origin',
            headers: { 'X-Requested-With': 'fetch' }, body: bodyParams
        }).then(function (r) {
            return r.json().catch(function () { return { ok: false }; });
        }).then(function (d) {
            if (d && d.ok) {
                renderSubsTable(el.out, d);
                if (total > MAX_SUBS_USERS) {
                    el.out.insertAdjacentHTML('afterbegin',
                        '<p class="contest-hint">Проверены первые ' + MAX_SUBS_USERS
                        + ' из ' + total + ' участников.</p>');
                }
            } else {
                el.out.innerHTML = '<p class="contest-hint">'
                    + esc((d && d.error) || 'Не удалось проверить подписки.') + '</p>';
            }
        }).catch(function () {
            el.out.innerHTML = '<p class="contest-hint">Сеть недоступна — попробуйте ещё раз.</p>';
        });
    }

    function renderSubsTable(out, d) {
        var groups = (d && d.groups) || [];
        var results = (d && d.results) || {};
        var rows = (d && d.users) || [];
        var html = '<p class="contest-hint">Участников: ' + rows.length
            + ', пабликов: ' + groups.length + '</p>'
            + '<table class="contest-subs-table"><thead><tr><th>Участник</th>';
        groups.forEach(function (g) {
            var label = g.name || g.ref || '?';
            var href = g.url || '#';
            html += '<th><a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + '</a>'
                + (g.error ? ' <span class="contest-subs__err" title="' + esc(g.error) + '">⚠</span>' : '')
                + '</th>';
        });
        html += '</tr></thead><tbody>';
        rows.forEach(function (w) {
            var name = w.name || ('id' + w.id);
            var nameHtml = w.url
                ? '<a href="' + esc(w.url) + '" target="_blank" rel="noopener noreferrer">' + esc(name) + '</a>'
                : esc(name);
            var prize = lastPrizeById[w.id];
            html += '<tr><td>' + nameHtml
                + (prize ? '<span class="contest-subs__prize">' + esc(prize) + '</span>' : '')
                + '</td>';
            groups.forEach(function (g) {
                var cell = '?';
                var cls = 'contest-subs__cell contest-subs__cell--unknown';
                if (g.id != null && results[String(g.id)] && !results[String(g.id)].error) {
                    var v = results[String(g.id)][String(w.id)];
                    if (v === true) { cell = '✓'; cls = 'contest-subs__cell contest-subs__cell--yes'; }
                    else if (v === false) { cell = '—'; cls = 'contest-subs__cell contest-subs__cell--no'; }
                } else if (g.id != null && results[String(g.id)] && results[String(g.id)].error) {
                    cell = '⚠'; cls = 'contest-subs__cell contest-subs__cell--err';
                }
                html += '<td class="' + cls + '">' + cell + '</td>';
            });
            html += '</tr>';
        });
        html += '</tbody></table>';
        out.innerHTML = html;
    }

    function bindSubs() {
        var el = subsElements();
        if (!el.enable || !el.body || !el.groupsBox || el.enable.dataset.bound) return;
        el.enable.dataset.bound = '1';

        function addGroupRow(value) {
            var row = document.createElement('div');
            row.className = 'contest-subs__row';
            var input = document.createElement('input');
            input.type = 'text';
            input.className = 'contest-input contest-subs__group';
            input.placeholder = 'vk.com/public123, club456 или короткое имя';
            input.value = value || '';
            var rm = document.createElement('button');
            rm.type = 'button';
            rm.className = 'contest-subs__remove';
            rm.title = 'Убрать';
            rm.textContent = '×';
            row.appendChild(input);
            row.appendChild(rm);
            el.groupsBox.appendChild(row);
            return input;
        }

        el.enable.addEventListener('change', function () {
            el.body.hidden = !el.enable.checked;
            if (el.enable.checked && !el.groupsBox.children.length) addGroupRow('');
        });
        if (el.addBtn) {
            el.addBtn.addEventListener('click', function () { addGroupRow(''); });
        }
        el.groupsBox.addEventListener('click', function (e) {
            var rm = e.target.closest ? e.target.closest('.contest-subs__remove') : null;
            if (rm) rm.parentNode.remove();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
