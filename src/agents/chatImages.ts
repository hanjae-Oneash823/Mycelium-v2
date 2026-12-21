/** A pasted image reaches the agent as a shell-quoted absolute path in the message text
 *  (see `savePastedImageForTerminal`). The UI hides those paths and shows thumbnails instead. */
const QUOTED_IMAGE_PATH = /\s*'(\/[^']+\.(?:png|jpe?g|gif|webp|bmp|tiff?|heic))'/gi;

export interface ChatImageSplit {
  text: string;
  images: string[];
}

/** The message with its pasted image paths taken out, and those paths (unquoted). */
export function splitChatImages(text: string): ChatImageSplit {
  const images = [...text.matchAll(QUOTED_IMAGE_PATH)].map((match) => match[1]);
  return { text: text.replace(QUOTED_IMAGE_PATH, '').trim(), images };
}
