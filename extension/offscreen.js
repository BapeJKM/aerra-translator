// Plays speech for the panel (lib/speech.js drives it). pause answers the current time, so a resume
// after Chrome closed this page can start again from there.
let audio = null;

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.target !== "offscreen") return false;
  if (message.action === "play") {
    audio?.pause();
    audio = new Audio(message.data);
    audio.onended = () => chrome.runtime.sendMessage({ type: "audio-ended" });
    if (message.at) audio.currentTime = message.at;
    audio.playbackRate = message.rate || 1;
    audio.play().then(() => reply(true), () => reply(false));
    return true;
  }
  if (message.action === "pause") {
    audio?.pause();
    reply(audio ? audio.currentTime : 0);
    return false;
  }
  if (message.action === "resume") audio?.play().catch(() => {});
  if (message.action === "rate" && audio) audio.playbackRate = message.rate || 1;
  if (message.action === "stop") {
    audio?.pause();
    audio = null;
  }
  reply(true);
  return false;
});
