'use strict';

function escapeLiteral(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wildcardSource(pattern) {
  return pattern.split('*').map(escapeLiteral).join('.*');
}

function matchPatternToRegExp(pattern) {
  if (pattern === '<all_urls>') return /^https?:\/\/.+/;
  const m = pattern.match(/^(\*|http|https|file|ftp):\/\/(\*|(?:\*\.)?[^/*]+)?(\/.*)$/);
  if (!m) return null;
  const [, scheme, host = '', path] = m;
  let source = scheme === '*' ? 'https?' : scheme;
  source += '://';
  if (host === '*') source += '[^/]+';
  else if (host.startsWith('*.')) source += '(?:[^/]+\\.)?' + escapeLiteral(host.slice(2));
  else source += escapeLiteral(host);
  return new RegExp('^' + source + wildcardSource(path) + '$');
}

module.exports = { matchPatternToRegExp, wildcardSource };
