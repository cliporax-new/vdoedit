import { useEffect, useState, type RefObject } from "react";
import { Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Keep player chrome outside the picture: native video shadows cannot shade a sibling canvas. */
export function VideoPreviewControls({ videoRef, disabled, src }: { videoRef: RefObject<HTMLVideoElement | null>; disabled: boolean; src: string }) {
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const sync = () => {
      setTime(video.currentTime);
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      setPlaying(!video.paused);
      setMuted(video.muted);
    };
    const events = ["timeupdate", "loadedmetadata", "durationchange", "play", "pause", "ended", "volumechange"];
    events.forEach(event => video.addEventListener(event, sync));
    sync();
    return () => events.forEach(event => video.removeEventListener(event, sync));
  }, [src, videoRef]);
  const clock = (value: number) => `${Math.floor(value / 60)}:${Math.floor(value % 60).toString().padStart(2, "0")}`;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card p-2">
      <Button size="icon" variant="ghost" disabled={disabled} aria-label={playing ? "Pause video" : "Play video"} title={playing ? "Pause" : "Play"} onClick={() => {
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) void video.play().catch(() => {}); else video.pause();
      }}>{playing ? <Pause /> : <Play />}</Button>
      <input type="range" className="min-w-0 flex-1 accent-primary" aria-label="Video position" min={0} max={duration || 1} step={0.01} value={Math.min(time, duration || 1)} disabled={disabled || !duration} onChange={event => {
        const video = videoRef.current;
        if (video) video.currentTime = Number(event.target.value);
      }} />
      <span className="w-24 text-center font-mono text-xs tabular-nums text-muted-foreground">{clock(time)} / {clock(duration)}</span>
      <Button size="icon" variant="ghost" disabled={disabled} aria-label={muted ? "Unmute video" : "Mute video"} title={muted ? "Unmute" : "Mute"} onClick={() => {
        const video = videoRef.current;
        if (video) video.muted = !video.muted;
      }}>{muted ? <VolumeX /> : <Volume2 />}</Button>
      <Button size="icon" variant="ghost" disabled={disabled} aria-label="Fullscreen preview" title="Fullscreen" onClick={() => {
        const container = videoRef.current?.parentElement?.parentElement;
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        else if (container?.requestFullscreen) void container.requestFullscreen().catch(() => {});
      }}><Maximize /></Button>
    </div>
  );
}