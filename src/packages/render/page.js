// 导航完成 ≠ 可以出图: 字体与图标可能还在解码, 提前导出会拿到问号或缺图
// 因此输出器不通过 page.goto 直接加载, 而是由渲染器提供 load

// 在浏览器里执行, 必须自包含
async function waitUntilReady(options = {}) {
  const { fonts = true, images = true, timeout = 5000 } = options;
  const tasks = [];

  if (fonts && document.fonts && document.fonts.ready) {
    tasks.push(document.fonts.ready);
  }

  if (images) {
    for (const image of Array.from(document.images)) {
      if (image.complete) continue;
      tasks.push(
        new Promise((resolve) => {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', resolve, { once: true });
        })
      );
    }
  }

  if (timeout > 0) {
    // 资源异常时不让渲染无限等待
    let timer = null;
    const guard = new Promise((resolve) => {
      timer = setTimeout(resolve, timeout);
    });
    await Promise.race([Promise.all(tasks), guard]);
    if (timer) clearTimeout(timer);
  } else {
    await Promise.all(tasks);
  }

  return {
    fonts: document.fonts ? document.fonts.status : 'unsupported',
    images: document.images.length,
  };
}

async function gotoPage(page, url, gotoOptions = {}, readyOptions = {}) {
  await page.goto(url, gotoOptions);
  return page.evaluate(waitUntilReady, readyOptions);
}

module.exports = { gotoPage, waitUntilReady };
