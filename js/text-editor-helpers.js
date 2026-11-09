(function (root) {
  const INDENT = '    ';
  const CLOSES_BLOCK = /^(?:endif|endfor|endwhile|endrepeat|endswitch|endprocedure|endwaituntil)\b/i;

  function opensIndentedBlock(line) {
    const text = line.trim();
    if (!text) return false;
    if (/^(?:if|else|elseif|repeat|while|for|procedure|def)\b.*:\s*$/i.test(text)) return true;
    return /^(?:if\b.+\bthen|elseif\b.+\bthen|else|for\b.+\b(?:times|to)\b.*|while\b.+\bmax\s+\d+|repeat\s+until\b.+\bmax\s+\d+|switch\b.+|case\b.+|default|procedure\b.+|def\b.+)$/i.test(text);
  }

  function getNewlineIndent(source, cursor) {
    if (typeof source !== 'string' || !Number.isInteger(cursor) || cursor < 0 || cursor > source.length) {
      throw new RangeError('Editor source and cursor position are invalid.');
    }

    const lineStart = source.lastIndexOf('\n', cursor - 1) + 1;
    const linePrefix = source.slice(lineStart, cursor);
    const indentation = linePrefix.match(/^[ \t]*/)[0];
    if (CLOSES_BLOCK.test(linePrefix.trim())) {
      return indentation.startsWith(INDENT) ? indentation.slice(INDENT.length) : '';
    }
    return opensIndentedBlock(linePrefix) ? indentation + INDENT : indentation;
  }

  function getExplicitBlockTerminator(line) {
    const text = line.trim();
    if (text.endsWith(':')) return null;
    if (/^if\b.+\bthen$/i.test(text)) return 'EndIf';
    if (/^for\b.+\b(?:times|to)\b.*$/i.test(text)) return 'EndFor';
    if (/^while\b.+\bmax\s+\d+$/i.test(text)) return 'EndWhile';
    if (/^repeat\s+until\b.+\bmax\s+\d+$/i.test(text)) return 'EndRepeat';
    if (/^switch\b.+$/i.test(text)) return 'EndSwitch';
    if (/^procedure\b.+$/i.test(text)) return 'EndProcedure';
    if (/^wait\s+until\b.+$/i.test(text)) return 'EndWaitUntil';
    return null;
  }

  function toggleLineComments(source, selectionStart, selectionEnd) {
    if (typeof source !== 'string' ||
        !Number.isInteger(selectionStart) || !Number.isInteger(selectionEnd) ||
        selectionStart < 0 || selectionEnd < selectionStart || selectionEnd > source.length) {
      throw new RangeError('Editor source and selection positions are invalid.');
    }

    const firstLineStart = source.lastIndexOf('\n', selectionStart - 1) + 1;
    let lastSelectedPosition = selectionEnd > selectionStart ? selectionEnd - 1 : selectionStart;
    if (lastSelectedPosition > firstLineStart && source[lastSelectedPosition - 1] === '\n') {
      lastSelectedPosition -= 1;
    }
    const endOfLastLine = source.indexOf('\n', lastSelectedPosition);
    const lastLineEnd = endOfLastLine === -1 ? source.length : endOfLastLine;
    const lines = source.slice(firstLineStart, lastLineEnd).split('\n');
    const comments = [];
    let lineOffset = firstLineStart;
    lines.forEach(line => {
      if (!line.trim()) {
        comments.push(null);
      } else {
        const indentation = line.match(/^[ \t]*/)[0].length;
        const commentStart = lineOffset + indentation;
        comments.push({
          start: commentStart,
          remove: source[commentStart] === '#',
          indentation: commentStart
        });
      }
      lineOffset += line.length + 1;
    });
    const nonblankComments = comments.filter(Boolean);
    if (nonblankComments.length === 0) {
      return { text: source, selectionStart, selectionEnd };
    }

    const uncomment = nonblankComments.every(comment => comment.remove);
    const edits = [];
    lines.forEach((_line, index) => {
      const comment = comments[index];
      if (comment) {
        if (uncomment && comment.remove) {
          const removeLength = source[comment.start + 1] === ' ' ? 2 : 1;
          edits.push({ start: comment.start, removeLength, insertText: '' });
        } else if (!uncomment && !comment.remove) {
          edits.push({ start: comment.indentation, removeLength: 0, insertText: '# ' });
        }
      }
    });

    let text = source;
    edits.slice().reverse().forEach(edit => {
      text = `${text.slice(0, edit.start)}${edit.insertText}${text.slice(edit.start + edit.removeLength)}`;
    });
    const mapPosition = position => {
      let shift = 0;
      for (const edit of edits) {
        if (position < edit.start) break;
        if (edit.removeLength > 0 && position < edit.start + edit.removeLength) {
          return edit.start + shift;
        }
        shift += edit.insertText.length - edit.removeLength;
      }
      return position + shift;
    };

    return {
      text,
      selectionStart: mapPosition(selectionStart),
      selectionEnd: mapPosition(selectionEnd)
    };
  }

  function changeLineIndentation(source, selectionStart, selectionEnd, outdent = false) {
    if (typeof source !== 'string' ||
        !Number.isInteger(selectionStart) || !Number.isInteger(selectionEnd) ||
        selectionStart < 0 || selectionEnd < selectionStart || selectionEnd > source.length ||
        typeof outdent !== 'boolean') {
      throw new RangeError('Editor source and selection positions are invalid.');
    }

    const firstLineStart = source.lastIndexOf('\n', selectionStart - 1) + 1;
    const lastSelectedPosition = selectionEnd > selectionStart ? selectionEnd - 1 : selectionStart;
    const endOfLastLine = source.indexOf('\n', lastSelectedPosition);
    const lastLineEnd = endOfLastLine === -1 ? source.length : endOfLastLine;
    const lines = source.slice(firstLineStart, lastLineEnd).split('\n');
    const edits = [];
    let lineOffset = firstLineStart;

    lines.forEach(line => {
      if (outdent) {
        const whitespace = line.match(/^(?: {1,4}|\t)/);
        if (whitespace) {
          edits.push({ start: lineOffset, removeLength: whitespace[0].length, insertText: '' });
        }
      } else {
        edits.push({ start: lineOffset, removeLength: 0, insertText: INDENT });
      }
      lineOffset += line.length + 1;
    });

    let text = source;
    edits.slice().reverse().forEach(edit => {
      text = `${text.slice(0, edit.start)}${edit.insertText}${text.slice(edit.start + edit.removeLength)}`;
    });

    const mapPosition = position => {
      let shift = 0;
      for (const edit of edits) {
        if (position < edit.start) break;
        if (edit.removeLength > 0 && position < edit.start + edit.removeLength) {
          return edit.start + shift;
        }
        shift += edit.insertText.length - edit.removeLength;
      }
      return position + shift;
    };

    return {
      text,
      selectionStart: mapPosition(selectionStart),
      selectionEnd: mapPosition(selectionEnd)
    };
  }

  function moveSelectedLines(source, selectionStart, selectionEnd, direction) {
    if (typeof source !== 'string' ||
        !Number.isInteger(selectionStart) || !Number.isInteger(selectionEnd) ||
        selectionStart < 0 || selectionEnd < selectionStart || selectionEnd > source.length ||
        ![-1, 1].includes(direction)) {
      throw new RangeError('Editor source, selection positions, or move direction are invalid.');
    }

    const lines = source.split('\n');
    const firstLineStart = source.lastIndexOf('\n', selectionStart - 1) + 1;
    const lastSelectedPosition = selectionEnd > selectionStart ? selectionEnd - 1 : selectionStart;
    const lastLineStart = source.lastIndexOf('\n', lastSelectedPosition - 1) + 1;
    const firstLineIndex = source.slice(0, firstLineStart).split('\n').length - 1;
    const lastLineIndex = source.slice(0, lastLineStart).split('\n').length - 1;
    const adjacentLineIndex = direction < 0 ? firstLineIndex - 1 : lastLineIndex + 1;
    if (adjacentLineIndex < 0 || adjacentLineIndex >= lines.length) {
      return { text: source, selectionStart, selectionEnd };
    }

    const movedLines = lines.slice();
    if (direction < 0) {
      const [previousLine] = movedLines.splice(firstLineIndex - 1, 1);
      movedLines.splice(lastLineIndex, 0, previousLine);
    } else {
      const [nextLine] = movedLines.splice(lastLineIndex + 1, 1);
      movedLines.splice(firstLineIndex, 0, nextLine);
    }

    const newGroupStart = movedLines
      .slice(0, direction < 0 ? firstLineIndex - 1 : firstLineIndex + 1)
      .reduce((length, line) => length + line.length + 1, 0);
    const relativeStart = selectionStart - firstLineStart;
    const relativeEnd = selectionEnd - firstLineStart;
    return {
      text: movedLines.join('\n'),
      selectionStart: newGroupStart + relativeStart,
      selectionEnd: newGroupStart + relativeEnd
    };
  }

  const api = { getNewlineIndent, getExplicitBlockTerminator, toggleLineComments, changeLineIndentation, moveSelectedLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexTextEditorHelpers = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
