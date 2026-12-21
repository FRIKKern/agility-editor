// A mail client may drop the head or custom properties. Keep an opaque fallback pair followed by
// the scheme-aware pair, and carry the article's type directly on the presentation table.
import { SERIF } from '../model/article.js';
import { darkCaption, darkInk, darkPaper, lightCaption, lightInk, lightPaper } from './mail-card-tokens.js';

const swatch = channels => '#' + channels.map(c => c.toString(16).padStart(2, '0')).join('');
const neutral = channel => swatch([channel, channel, channel]);
export const LIGHT_PAPER = swatch(lightPaper);
const day = neutral(lightInk), night = neutral(darkInk);
const caption = neutral(lightCaption);
export const MAIL_PAPER = `background-color: ${LIGHT_PAPER}; color: ${day}; `
  + `background-color: light-dark(${LIGHT_PAPER}, ${neutral(darkPaper)}); color: light-dark(${day}, ${night});`;
export const MAIL_TYPE = `font-family: ${SERIF}; font-size: 20px; font-size: 1.25rem; line-height: 1.65;`;
export const MAIL_GUTTER_PX = 32;
export const MAIL_BODY = `margin: 16px ${MAIL_GUTTER_PX}px; ${MAIL_TYPE} ${MAIL_PAPER}`;
export const INTRO = ' style="font-size: 25px; font-size: 1.5625rem; line-height: 1.5;"';
export const FALLBACK_ACTION = ' style="font-size: 25px; font-size: 1.5625rem; line-height: 1.5; font-weight: bold;"';
export const ARTICLE_OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
  + ' style="width: 100%; max-width: 600px; margin: 0 auto; table-layout: fixed; overflow-wrap: anywhere; '
  + `${MAIL_TYPE} ${MAIL_PAPER}"><tbody>`;
// The exported dark rule overrides both inline fallbacks on captions and quote attributions.
export const CREDIT = ' class="mail-credit" style="margin: 8px 0 20px; font-size: 17px; font-size: 1.0625rem; '
  + `line-height: 1.45; color: ${caption}; color: light-dark(${caption}, ${neutral(darkCaption)});"`;
export const PULL = ' data-block-type="quote" style="text-align: center; padding: 16px 8px; '
  + 'font-size: 30px; font-size: 1.875rem; line-height: 1.3;"';
export const PHOTO = ' style="display: block; max-width: 100%; height: auto; border: 0;"';
export const TITLES = Object.freeze([40, 30, 24, 22, 20, 18].map(size =>
  ` style="font-size: ${size}px; font-size: ${size / 16}rem; line-height: 1.18; `
  + 'margin: 24px 0 12px; font-weight: bold;"'));

// Only these complete attributes can pass the article validator.
export const ARTICLE_STYLES = [CREDIT, INTRO, FALLBACK_ACTION, ...TITLES]
  .map(value => value.replace(/[.()]/g, '\\$&')).join('|');
