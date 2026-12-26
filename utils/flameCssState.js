const { readFile, stat } = require('fs/promises');
const path = require('path');

const DEFAULT_CSS_PATH = path.join(__dirname, '../public/flame.css');
const DEFAULT_INDEX_PATH = path.join(__dirname, '../public/index.html');
const FLAME_CSS_LINK_RE = /<link\b[^>]*\bhref=["']\/flame\.css["'][^>]*>\s*/i;

let cssStateCache = null;
let htmlCache = null;

const hasCustomCss = async (cssPath = DEFAULT_CSS_PATH) => {
  let info;
  try {
    info = await stat(cssPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      cssStateCache = null;
      return false;
    }
    throw err;
  }

  if (info.size === 0) {
    cssStateCache = {
      path: cssPath,
      mtimeMs: info.mtimeMs,
      size: 0,
      hasCss: false,
    };
    return false;
  }

  if (
    cssStateCache &&
    cssStateCache.path === cssPath &&
    cssStateCache.mtimeMs === info.mtimeMs &&
    cssStateCache.size === info.size
  ) {
    return cssStateCache.hasCss;
  }

  const content = await readFile(cssPath, 'utf8');
  const nonEmpty = content.trim().length > 0;
  cssStateCache = {
    path: cssPath,
    mtimeMs: info.mtimeMs,
    size: info.size,
    hasCss: nonEmpty,
  };
  return nonEmpty;
};

const stripFlameCssLink = (html) => html.replace(FLAME_CSS_LINK_RE, '');

const renderIndexHtml = async ({
  indexPath = DEFAULT_INDEX_PATH,
  cssPath = DEFAULT_CSS_PATH,
} = {}) => {
  const [info, customCssActive] = await Promise.all([
    stat(indexPath),
    hasCustomCss(cssPath),
  ]);

  if (
    !htmlCache ||
    htmlCache.path !== indexPath ||
    htmlCache.mtimeMs !== info.mtimeMs ||
    htmlCache.size !== info.size
  ) {
    const rawHtml = await readFile(indexPath, 'utf8');
    htmlCache = {
      path: indexPath,
      mtimeMs: info.mtimeMs,
      size: info.size,
      rawHtml,
      strippedHtml: stripFlameCssLink(rawHtml),
    };
  }

  return customCssActive ? htmlCache.rawHtml : htmlCache.strippedHtml;
};

const invalidateFlameCssCache = () => {
  cssStateCache = null;
};

const clearAllCaches = () => {
  cssStateCache = null;
  htmlCache = null;
};

module.exports = {
  DEFAULT_CSS_PATH,
  DEFAULT_INDEX_PATH,
  hasCustomCss,
  stripFlameCssLink,
  renderIndexHtml,
  invalidateFlameCssCache,
  clearAllCaches,
};
