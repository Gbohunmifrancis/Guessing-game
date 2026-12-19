/*
 * Asake background music through a visible, embedded YouTube mini-player.
 *
 * - Nothing loads until the host taps play (browsers block autoplay with sound,
 *   and the game must work offline without the music).
 * - The player lives outside the game screen, so it keeps playing across every
 *   screen without restarting.
 * - Volume starts low (30) so the room can talk over it.
 * - A video that YouTube refuses to embed is skipped automatically.
 */
(function (root) {
  "use strict";

  function svg(body) {
    return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">' + body + "</svg>";
  }
  var ICONS = {
    play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
    pause: svg('<rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor"/>'),
    next: svg('<path d="M5.5 5.5v13l9-6.5z" fill="currentColor"/><rect x="15.5" y="5.5" width="3" height="13" rx="1" fill="currentColor"/>'),
    sound: svg('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    muted: svg('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    shrink: svg('<path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
    expand: svg('<path d="M6 14.5l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>')
  };


  var TRACKS = [
    { title: "Lonely At The Top", id: "bbVZo4Yw7pI" },
    { title: "Organise", id: "_u4_iWCvZ5c" },
    { title: "Peace Be Unto You (PBUY)", id: "MefXQvGTYtE" },
    { title: "Remember", id: "dPaVQ8C7KrA" },
    { title: "Joha", id: "fXl5dPuiJa0" },
    { title: "Basquiat", id: "rjeoG7VcOB4" }
  ];
  var VOLUME = 30;
  var API_URL = "https://www.youtube.com/iframe_api";

  var dock, els;
  var player = null;
  var apiPromise = null;
  var index = 0;
  var muted = false;
  var playing = false;
  var failedInARow = 0;
  var enabled = true;

  function $(sel) {
    return dock.querySelector(sel);
  }

  function init(dockEl, opts) {
    dock = dockEl;
    els = {
      start: $(".dock-start"),
      track: $(".dock-track"),
      status: $(".dock-status"),
      play: $(".dock-play"),
      next: $(".dock-next"),
      mute: $(".dock-mute"),
      collapse: $(".dock-collapse"),
      video: $(".dock-video")
    };
    els.next.innerHTML = ICONS.next;
    els.collapse.innerHTML = ICONS.shrink;
    els.start.addEventListener("click", start);
    els.play.addEventListener("click", togglePlay);
    els.next.addEventListener("click", next);
    els.mute.addEventListener("click", toggleMute);
    els.collapse.addEventListener("click", function () {
      var collapsed = dock.classList.toggle("is-collapsed");
      els.collapse.setAttribute("aria-label", collapsed ? "Expand music player" : "Shrink music player");
      els.collapse.innerHTML = collapsed ? ICONS.expand : ICONS.shrink;
    });
    setEnabled(opts && opts.enabled !== false);
    render();
  }

  function loadApi() {
    if (apiPromise) return apiPromise;
    apiPromise = new Promise(function (resolve, reject) {
      if (root.YT && root.YT.Player) return resolve(root.YT);
      var prev = root.onYouTubeIframeAPIReady;
      root.onYouTubeIframeAPIReady = function () {
        if (typeof prev === "function") prev();
        resolve(root.YT);
      };
      var s = document.createElement("script");
      s.src = API_URL;
      s.async = true;
      s.onerror = function () {
        apiPromise = null;
        reject(new Error("YouTube could not be reached"));
      };
      document.head.appendChild(s);
    });
    return apiPromise;
  }

  // Called only from a tap on "Play Asake".
  function start() {
    if (!enabled) return;
    if (player) {
      player.playVideo();
      return;
    }
    dock.dataset.state = "loading";
    setStatus("Loading YouTube…");
    loadApi().then(
      function (YT) {
        var mount = document.createElement("div");
        mount.id = "yt-player";
        els.video.appendChild(mount);
        player = new YT.Player(mount, {
          width: "100%",
          height: "100%",
          videoId: TRACKS[index].id,
          playerVars: { autoplay: 1, playsinline: 1, rel: 0, controls: 1 },
          events: {
            onReady: function (e) {
              e.target.setVolume(VOLUME);
              if (muted) e.target.mute();
              e.target.playVideo();
              dock.dataset.state = "ready";
              setStatus("");
              render();
            },
            onStateChange: onStateChange,
            onError: onError
          }
        });
      },
      function () {
        dock.dataset.state = "idle";
        setStatus("Music couldn't load here. It needs internet and YouTube; the game works without it.");
        render();
      }
    );
  }

  function onStateChange(e) {
    var S = root.YT.PlayerState;
    if (e.data === S.PLAYING) {
      playing = true;
      failedInARow = 0;
    } else if (e.data === S.PAUSED || e.data === S.ENDED) {
      playing = false;
    }
    if (e.data === S.ENDED) next();
    render();
  }

  // 2: bad id, 5: HTML5 error, 100: removed/private, 101/150: embedding disabled.
  function onError() {
    failedInARow++;
    if (failedInARow >= TRACKS.length) {
      setStatus("These videos can't be played here right now.");
      playing = false;
      render();
      return;
    }
    setStatus("Skipped a video YouTube wouldn't play.");
    next();
  }

  function togglePlay() {
    if (!player) return start();
    if (playing) player.pauseVideo();
    else player.playVideo();
  }

  function next() {
    index = (index + 1) % TRACKS.length;
    if (player) {
      player.loadVideoById(TRACKS[index].id);
      player.setVolume(VOLUME);
    }
    render();
  }

  function toggleMute() {
    muted = !muted;
    if (player) {
      if (muted) player.mute();
      else player.unMute();
    }
    render();
  }

  // Off means off: stop playback and take the player out of the way.
  // Turning it back on waits for a new tap.
  function setEnabled(on) {
    enabled = !!on;
    if (!enabled && player) {
      try {
        player.destroy();
      } catch (e) {
        /* already gone */
      }
      player = null;
      playing = false;
      Array.prototype.slice.call(els.video.children).forEach(function (child) {
        if (child !== els.start) els.video.removeChild(child);
      });
      dock.dataset.state = "idle";
      setStatus("");
    }
    dock.hidden = !enabled;
    render();
  }

  function setStatus(text) {
    els.status.textContent = text;
    els.status.hidden = !text;
  }

  function render() {
    if (!els) return;
    els.track.textContent = "Asake: " + TRACKS[index].title;
    els.start.hidden = !!player;
    els.play.innerHTML = playing ? ICONS.pause : ICONS.play;
    els.play.setAttribute("aria-label", playing ? "Pause music" : "Play music");
    els.mute.innerHTML = muted ? ICONS.muted : ICONS.sound;
    els.mute.setAttribute("aria-label", muted ? "Unmute music" : "Mute music");
    dock.classList.toggle("is-playing", playing);
  }

  root.LT_Music = {
    init: init,
    setEnabled: setEnabled,
    tracks: TRACKS,
    isEnabled: function () {
      return enabled;
    }
  };
})(window);
