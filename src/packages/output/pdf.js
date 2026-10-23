const fs = require('node:fs');
const path = require('node:path');
const { pathToFileUrl } = require('../resource');

module.exports = {
  name: 'pdf',

  // filename 支持 {name} 占位, 见 package.json#build.output.pdf
  resolveOutputPath({ distDir, name, options = {} }) {
    const pattern = options.filename || '{name}.pdf';
    return path.join(distDir, pattern.replace(/\{name\}/g, name));
  },

  create(options = {}) {
    const { page: pageOptions = {}, pdf: pdfOptions = {} } = options;

    return {
      name: 'pdf',

      async run({ page, load, htmlPath, outputPath }) {
        if (!outputPath) throw new Error('pdf 输出器缺少 outputPath');

        // 等字体与图标就绪再出图, 否则中文可能渲染为问号
        const ready = await load(pathToFileUrl(htmlPath), pageOptions);
        await page.pdf({ path: outputPath, ...pdfOptions });

        return {
          outputPath,
          size: fs.statSync(outputPath).size,
          ready,
        };
      },
    };
  },
};
