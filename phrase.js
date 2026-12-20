// Pick a contiguous part of the message so a pasted search matches literally.
function checkpointPhrase(value, limit=100) {
  const text=(value || '').replace(/\s+/gu,' ').trim();
  // Messenger exposes system descriptions as if they were the message body.
  // Reject the whole label before splitting on emoji or trimming numbers.
  if(/^(?:you )?(?:(?:sent|shared|attached|uploaded) )?(?:(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|several|multiple|\d+) )?(?:[\p{L}-]+ ){0,4}(?:files?|attachments?|clips?|recordings?|messages?|images?|photos?|videos?|documents?|stickers?|gifs?|audio|reels?|links?) (?:attached|uploaded)(?:$|[\s.,:;!()–—-])/iu.test(text)) return null;
  const media=/^(?:you )?(?:(?:sent|shared|attached|uploaded) )?(?:(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|several|multiple|\d+) )?(?:images?|photos?|pictures?|videos?|stickers?|gifs?|attachments?|files?|documents?|audio|(?:audio|voice|video|sound|music|image|photo|media|document|pdf) (?:files?|attachments?|messages?|clips?|recordings?|notes?)|links?|reels?)(?: (?:attached|shared|sent|uploaded))?[.!]?$/i;
  const filename=/^[^/\\]+\.(?:png|jpe?g|webp|heic|gif|mp3|m4a|aac|ogg|opus|wav|flac|mp4|mov|webm|pdf|docx?|zip)$/i;
  if(media.test(text) || filename.test(text)) return null;
  const separator=/(?:[#*0-9]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u20E3\u{E0020}-\u{E007F}]|(?:https?:\/\/|www\.)\S+)/gu;
  let best=null;
  for(const part of text.split(separator)) {
    const clean=part.trim();
    if(media.test(clean) || filename.test(clean) || /^(?:a |an )?(?:photo|image|picture) (?:attachment|may contain|of |by )/i.test(clean) || /^(?:you )?(?:unsent|removed|deleted) (?:a |this )?message[.!]?$/i.test(clean)) continue;
    const words=[...clean.matchAll(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu)];
    if(words.length<2) continue;
    const start=words[0].index;
    const usable=words.filter(word=>word.index+word[0].length-start<=limit);
    if(usable.length<2) continue;
    const last=usable.at(-1);
    const phrase=clean.slice(start,last.index+last[0].length);
    if(media.test(phrase)) continue;
    if(!best || usable.length>best.words) best={phrase,words:usable.length};
  }
  return best;
}
