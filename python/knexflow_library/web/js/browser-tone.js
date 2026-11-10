async function playBrowserTestTone() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (typeof AudioContextConstructor !== 'function') {
    throw new Error('Browser audio playback is not supported in this browser.');
  }

  const audioContext = new AudioContextConstructor();
  let oscillator;
  let gain;

  try {
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }

    oscillator = audioContext.createOscillator();
    gain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(440, audioContext.currentTime);
    gain.gain.setValueAtTime(0, audioContext.currentTime);
    gain.gain.linearRampToValueAtTime(0.18, audioContext.currentTime + 0.02);
    gain.gain.linearRampToValueAtTime(0, audioContext.currentTime + 0.5);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    await new Promise((resolve) => {
      oscillator.onended = resolve;
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.5);
    });
  } finally {
    if (oscillator) oscillator.disconnect();
    if (gain) gain.disconnect();
    if (audioContext.state !== 'closed') await audioContext.close();
  }
}

window.playBrowserTestTone = playBrowserTestTone;
