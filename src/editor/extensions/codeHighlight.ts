import { HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';

/**
 * Token → class map for code (colors in codeHighlight.css, loaded by main.tsx), drawn from the app's own accent palette so it
 * follows light and dark mode. Classes rather than inline colors, so chat
 * blocks can use it without an editor on the page to mount the styles.
 *
 * The editor applies this to the Markdown around the code too: leave out tags
 * Markdown itself uses (`meta`, `atom`, `labelName`, `url`, `heading`...).
 */
export const codeHighlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], class: 'code-keyword' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], class: 'code-string' },
  { tag: [tags.number, tags.bool, tags.null], class: 'code-number' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.macroName, tags.standard(tags.variableName)], class: 'code-function' },
  { tag: [tags.typeName, tags.className, tags.tagName], class: 'code-type' },
  { tag: [tags.propertyName, tags.attributeName], class: 'code-property' },
  { tag: tags.inserted, class: 'code-string' },
  { tag: tags.deleted, class: 'code-number' },
  { tag: tags.comment, class: 'code-comment' },
]);
