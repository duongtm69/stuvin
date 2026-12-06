/* STUVIN lead capture widget. Load with data-studio="your-studio-slug". */
(function () {
  'use strict'

  var script = document.currentScript
  if (!script) return

  var studio = script.getAttribute('data-studio')
  if (!studio || !/^[a-z0-9-]{1,100}$/i.test(studio)) return

  var base = new URL(script.src).origin
  var widgetId = 'stuvin-lead-widget-' + studio
  if (document.getElementById(widgetId)) return

  fetch(base + '/api/public/webchat/config?studio=' + encodeURIComponent(studio), {
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
  })
    .then(function (response) {
      if (!response.ok) return null
      return response.json()
    })
    .then(function (payload) {
      if (!payload || !payload.data) return
      var config = payload.data
      var color = /^#[0-9a-fA-F]{6}$/.test(config.widgetColor) ? config.widgetColor : '#4F46E5'

      var host = document.createElement('div')
      host.id = widgetId
      var shadow = host.attachShadow({ mode: 'open' })
      var style = document.createElement('style')
      style.textContent = [
        ':host{all:initial;position:fixed;right:20px;bottom:20px;z-index:2147483000;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}',
        'button{border:0;background:' + color + ';color:#fff;padding:13px 18px;border-radius:999px;box-shadow:0 8px 28px rgba(0,0,0,.22);cursor:pointer;font:600 14px system-ui,-apple-system,sans-serif}',
        'button:focus-visible{outline:3px solid #111;outline-offset:3px}',
        'iframe{display:none;position:absolute;right:0;bottom:62px;width:min(380px,calc(100vw - 40px));height:min(520px,calc(100vh - 110px));border:1px solid #ddd;border-radius:16px;background:#fff;box-shadow:0 12px 40px rgba(0,0,0,.22)}',
        'iframe[data-open="true"]{display:block}',
      ].join('')

      var button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Liên hệ studio'
      button.setAttribute('aria-label', 'Mở biểu mẫu liên hệ ' + String(config.studioName || 'studio'))
      button.setAttribute('aria-expanded', 'false')

      var frame = document.createElement('iframe')
      frame.title = 'Biểu mẫu liên hệ ' + String(config.studioName || 'studio')
      frame.setAttribute('loading', 'lazy')
      frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
      frame.setAttribute('data-open', 'false')

      button.addEventListener('click', function () {
        var open = frame.getAttribute('data-open') !== 'true'
        if (open && !frame.src) {
          frame.src = base + '/webchat/embed/' + encodeURIComponent(studio)
        }
        frame.setAttribute('data-open', open ? 'true' : 'false')
        button.setAttribute('aria-expanded', open ? 'true' : 'false')
        button.textContent = open ? 'Đóng' : 'Liên hệ studio'
      })

      shadow.appendChild(style)
      shadow.appendChild(frame)
      shadow.appendChild(button)
      document.body.appendChild(host)
    })
    .catch(function () {
      // A failed configuration request leaves the host page unchanged.
    })
})()
