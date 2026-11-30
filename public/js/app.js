(function () {
  const video = document.querySelector(".hero-video");
  const soundBtn = document.querySelector(".hero-sound");
  if (video) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let soundOn = false;
    let firstUnmute = true;
    const onLabel = soundBtn ? soundBtn.getAttribute("data-label-on") || soundBtn.textContent : "";
    const offLabel = soundBtn ? soundBtn.getAttribute("data-label-off") || "🔇" : "";
    const paintSound = () => {
      if (!soundBtn) return;
      const label = soundOn ? offLabel : onLabel;
      soundBtn.textContent = label;
      soundBtn.setAttribute("aria-pressed", soundOn ? "true" : "false");
      soundBtn.setAttribute("aria-label", label);
    };
    const sync = () => {
      if (reduce.matches) {
        video.pause();
        return;
      }
      if (!soundOn) video.muted = true;
      const pending = video.play();
      if (pending && pending.catch) pending.catch(() => {});
    };
    if (soundBtn) {
      soundBtn.addEventListener("click", () => {
        if (reduce.matches) return;
        if (!soundOn) {
          video.muted = false;
          if (firstUnmute) {
            video.currentTime = 0;
            firstUnmute = false;
          }
          soundOn = true;
          const pending = video.play();
          if (pending && pending.catch) pending.catch(() => {});
        } else {
          video.muted = true;
          soundOn = false;
        }
        paintSound();
      });
    }
    sync();
    if (reduce.addEventListener) reduce.addEventListener("change", sync);
  }
  const bar = document.querySelector(".sticky-cta");
  const hero = document.querySelector(".hero");
  if (bar && hero && "IntersectionObserver" in window) {
    const watcher = new IntersectionObserver(([entry]) => {
      bar.classList.toggle("is-hidden", entry.isIntersecting);
    });
    watcher.observe(hero);
  }

  const boot = document.getElementById("boot");
  if (boot) {
    const pricing = JSON.parse(boot.dataset.pricing || "{}");
    const pattern = boot.dataset.baht || "{n} baht";
    const labelBase = boot.dataset.base || "";
    const labelAnim = boot.dataset.anim || "";
    const labelLang = boot.dataset.lang || "";
    const labelTotal = boot.dataset.total || "";
    const money = (amount) => pattern.replace("{n}", Number(amount).toLocaleString("en-US"));

    document.querySelectorAll(".js-price").forEach((root) => {
      const total = root.querySelector(".js-total");
      const breakdown = root.querySelector(".js-break");
      const animated = root.querySelector(".js-animated");
      const langs = root.querySelector(".js-langs");
      const paint = () => {
        const selected = root.querySelector("input[data-count]:checked");
        const count = selected ? String(selected.value) : "";
        const base = pricing.base ? pricing.base[count] : undefined;
        if (base == null || !total) return;
        const anim = animated && animated.checked ? pricing.animated[count] : 0;
        const extraCount = Math.max(0, Math.min(pricing.maxLang || 10, Number(langs && langs.value) || 0));
        const extra = extraCount * (pricing.extraLang || 0);
        const parts = [`${labelBase} ${money(base)}`];
        if (anim) parts.push(`${labelAnim} ${money(anim)}`);
        if (extra) parts.push(`${labelLang} ${money(extra)}`);
        if (breakdown) breakdown.textContent = parts.join(" · ");
        total.textContent = `${labelTotal} ${money(base + anim + extra)}`.trim();
      };
      root.addEventListener("change", paint);
      root.addEventListener("input", paint);
      paint();
    });
  }

  document.querySelectorAll(".js-uploader").forEach((uploader) => {
    const input = uploader.querySelector(".js-files");
    const status = uploader.querySelector(".js-photo-status");
    const list = uploader.querySelector(".js-thumbs");
    const form = uploader.closest("form");
    if (!input || !status || !list || !form) return;
    const csrf = uploader.dataset.csrf || "";
    const max = Number(uploader.dataset.max || 12);
    const maxBytes = Number(uploader.dataset.maxBytes || 0);
    const data = uploader.dataset;

    const countPhotos = () => list.querySelectorAll('input[name="photo_ids"]').length;

    const say = (template, vars) => {
      let text = template || "";
      Object.entries(vars || {}).forEach(([key, value]) => {
        text = text.replaceAll(`{${key}}`, String(value));
      });
      status.textContent = text;
    };

    const refreshHint = () => {
      const type = form.querySelector('input[name="character_type"]:checked');
      const kind = type ? type.value : "person";
      const min = kind === "pet" ? Number(data.petMin) : Number(data.personMin);
      const count = countPhotos();
      if (count < min) say(data.msgFew, { min });
      else if (count > max) say(data.msgMany, { max: max });
      else if (kind === "person" && count < Number(data.personBest)) say(data.msgBest, { best: data.personBest });
      else say(data.msgOk, { count });
    };

    const addThumb = (id, src) => {
      const item = document.createElement("li");
      const image = document.createElement("img");
      image.src = src;
      image.alt = "";
      const hidden = document.createElement("input");
      hidden.type = "hidden";
      hidden.name = "photo_ids";
      hidden.value = id;
      const button = document.createElement("button");
      button.type = "submit";
      button.setAttribute("formaction", "/apply/photos/remove");
      button.setAttribute("formnovalidate", "");
      button.name = "remove_photo_id";
      button.value = id;
      button.textContent = data.removeLabel || "−";
      item.append(image, hidden, button);
      list.append(item);
    };

    input.addEventListener("change", async () => {
      const files = [...input.files];
      input.value = "";
      let done = 0;
      for (const file of files) {
        done += 1;
        if (countPhotos() >= max) {
          say(data.msgMany, { max });
          break;
        }
        say(data.msgUploading, { done, total: files.length });
        if (file.size > maxBytes) {
          say(data.msgSize, { mb: Math.round(maxBytes / (1024 * 1024)) });
          continue;
        }
        const body = new FormData();
        body.set("csrf", csrf);
        body.set("photo", file);
        try {
          const response = await fetch("/api/uploads", { method: "POST", body, credentials: "same-origin" });
          const payload = await response.json();
          if (!response.ok || !payload.ok) {
            const code = payload.error;
            if (code === "bad_size") say(data.msgSize, { mb: Math.round(maxBytes / (1024 * 1024)) });
            else if (code === "too_many") say(data.msgMany, { max });
            else if (code === "bad_type" || code === "empty") status.textContent = data.msgType || "";
            else status.textContent = data.msgFail || "";
            continue;
          }
          addThumb(payload.id, URL.createObjectURL(file));
        } catch {
          status.textContent = data.msgFail || "";
        }
      }
      refreshHint();
    });

    form.addEventListener("change", (event) => {
      if (event.target && event.target.name === "character_type") refreshHint();
    });
    refreshHint();
  });
})();
