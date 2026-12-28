import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Queue of saved TTS clip URLs played one after another in the browser.
 * `stop()` invalidates the previous playback token so late-arriving clips from
 * an earlier reply never auto-play over a newer one.
 */
export function useClipsPlayer() {
  const queueRef = useRef<string[]>([]);
  const playingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tokenRef = useRef(0);
  const [playing, setPlaying] = useState(false);

  const next = useCallback(() => {
    const url = queueRef.current.shift();
    if (!url) {
      playingRef.current = false;
      setPlaying(false);
      return;
    }
    const audio = new Audio(url);
    audioRef.current = audio;
    playingRef.current = true;
    setPlaying(true);
    const done = () => {
      if (audioRef.current === audio) audioRef.current = null;
      next();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
  }, []);

  const stop = useCallback((): number => {
    tokenRef.current += 1;
    queueRef.current = [];
    const audio = audioRef.current;
    audioRef.current = null;
    playingRef.current = false;
    setPlaying(false);
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    return tokenRef.current;
  }, []);

  const enqueue = useCallback(
    (url: string, token = tokenRef.current) => {
      if (token !== tokenRef.current) return;
      queueRef.current.push(url);
      if (!playingRef.current) next();
    },
    [next],
  );

  const play = useCallback(
    (urls: string[]) => {
      const token = stop();
      for (const url of urls) enqueue(url, token);
    },
    [stop, enqueue],
  );

  useEffect(
    () => () => {
      stop();
    },
    [stop],
  );

  return { enqueue, stop, play, playing };
}
