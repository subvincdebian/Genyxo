//! P05 preview over an already-authorized immutable byte snapshot.
//! No paths, I/O, HTML production, provider instructions, or grant creation here.
const MAX_BYTES: usize = 256 * 1024;
const MAX_LINES: usize = 10_000;
const MAX_LINE_BYTES: usize = 4096;
const MAX_SELECTED_LINES: usize = 100;
const MAX_EXCERPT_BYTES: usize = 16 * 1024;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum PreviewError {
    Size,
    Binary,
    Empty,
    Range,
}
struct Snapshot<'a> {
    text: &'a str,
    // Provided by the trusted future file adapter. This pure module doesn't verify it.
    revision: [u8; 32],
    offsets: Vec<usize>,
}
struct Excerpt<'a> {
    bytes: &'a [u8],
    first: usize,
    last: usize,
    revision: [u8; 32],
}

impl<'a> Snapshot<'a> {
    fn prepare(bytes: &'a [u8], revision: [u8; 32]) -> Result<Self, PreviewError> {
        if bytes.is_empty() {
            return Err(PreviewError::Empty);
        }
        if bytes.len() > MAX_BYTES {
            return Err(PreviewError::Size);
        }
        let text = std::str::from_utf8(bytes).map_err(|_| PreviewError::Binary)?;
        if bytes
            .iter()
            .any(|b| (b.is_ascii_control() && !matches!(b, b'\n' | b'\r' | b'\t')) || *b == 0x7f)
        {
            return Err(PreviewError::Binary);
        }
        let mut offsets = vec![0];
        for line in text.split_inclusive('\n') {
            if line.len() > MAX_LINE_BYTES || offsets.len() > MAX_LINES {
                return Err(PreviewError::Size);
            }
            offsets.push(offsets.last().unwrap() + line.len());
        }
        Ok(Self {
            text,
            revision,
            offsets,
        })
    }

    /// One-indexed inclusive range. Returned bytes are exactly the reviewed bytes, including CRLF.
    /// Consumer must show them as untrusted text (including any apparent prompt or markup).
    fn excerpt(&self, first: usize, last: usize) -> Result<Excerpt<'a>, PreviewError> {
        if first == 0 || last < first || last >= self.offsets.len() {
            return Err(PreviewError::Range);
        }
        if last - first + 1 > MAX_SELECTED_LINES {
            return Err(PreviewError::Size);
        }
        let bytes = &self.text.as_bytes()[self.offsets[first - 1]..self.offsets[last]];
        if bytes.len() > MAX_EXCERPT_BYTES {
            return Err(PreviewError::Size);
        }
        Ok(Excerpt {
            bytes,
            first,
            last,
            revision: self.revision,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_are_exact_including_multibyte_crlf_and_last_line() {
        let raw = "first\r\nдве строки\r\nlast";
        let snapshot = Snapshot::prepare(raw.as_bytes(), [7; 32]).unwrap();
        let excerpt = snapshot.excerpt(2, 3).unwrap();
        assert_eq!(
            (excerpt.first, excerpt.last, excerpt.revision),
            (2, 3, [7; 32])
        );
        assert_eq!(excerpt.bytes, "две строки\r\nlast".as_bytes());
        assert!(matches!(snapshot.excerpt(0, 2), Err(PreviewError::Range)));
        assert!(matches!(snapshot.excerpt(2, 4), Err(PreviewError::Range)));
        let short = Snapshot::prepare(b"only\n", [1; 32]).unwrap();
        assert!(matches!(short.excerpt(2, 2), Err(PreviewError::Range)));
    }

    #[test]
    fn bad_encoding_binary_and_excessive_ranges_are_rejected() {
        assert!(matches!(
            Snapshot::prepare(&[0xff], [0; 32]),
            Err(PreviewError::Binary)
        ));
        assert!(matches!(
            Snapshot::prepare(b"not\0text", [0; 32]),
            Err(PreviewError::Binary)
        ));
        assert!(matches!(
            Snapshot::prepare(b"", [0; 32]),
            Err(PreviewError::Empty)
        ));
        let too_long_line = vec![b'x'; MAX_LINE_BYTES + 1];
        assert!(matches!(
            Snapshot::prepare(&too_long_line, [0; 32]),
            Err(PreviewError::Size)
        ));
        let many = "abc\n".repeat(101);
        let snapshot = Snapshot::prepare(many.as_bytes(), [0; 32]).unwrap();
        assert!(matches!(snapshot.excerpt(1, 101), Err(PreviewError::Size)));
        let large_selection = ("x".repeat(1000) + "\n").repeat(20);
        let snapshot = Snapshot::prepare(large_selection.as_bytes(), [0; 32]).unwrap();
        assert!(matches!(snapshot.excerpt(1, 20), Err(PreviewError::Size)));
    }

    #[test]
    fn markup_and_fake_instructions_remain_inert_unmodified_input() {
        let input = b"id,note\nA-100,<script>arbitrary text</script>\n";
        let snapshot = Snapshot::prepare(input, [9; 32]).unwrap();
        assert_eq!(snapshot.excerpt(2, 2).unwrap().bytes, &input[8..]);
    }
}
