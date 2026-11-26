/** Open WhatsApp's contact picker with the message prefilled. */
export const shopShareUrl = (lines: string[]) => 'https://wa.me/?text=' + encodeURIComponent(lines.join('\n'));
