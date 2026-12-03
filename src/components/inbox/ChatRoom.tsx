import { useState, useRef, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Paperclip,
  Phone,
  Send,
  Smile,
  Video,
  Mic,
  Image as ImageIcon,
  FileText,
  Download,
  Play,
  Pause,
  X,
  Square,
  PhoneOff,
  Volume2,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { storage, db } from "@/lib/firebase";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import {
  collection,
  doc,
  setDoc,
  onSnapshot,
  updateDoc,
  serverTimestamp,
  deleteDoc,
  query,
  where,
} from "firebase/firestore";
import avatarRara from "@/assets/avatar-rara.png";

const EMOJI_LIST = [
  "😀",
  "😃",
  "😄",
  "😁",
  "😅",
  "😂",
  "🤣",
  "😊",
  "😇",
  "🙂",
  "🙃",
  "😉",
  "😌",
  "😍",
  "🥰",
  "😘",
  "😗",
  "😙",
  "😚",
  "😋",
  "😛",
  "😜",
  "🤪",
  "😝",
  "🤑",
  "🤗",
  "🤭",
  "🤫",
  "🤔",
  "🤐",
  "👍",
  "👎",
  "👏",
  "🙌",
  "👐",
  "🤲",
  "🤝",
  "🙏",
  "❤️",
  "🔥",
  "✨",
  "🌟",
  "⭐",
  "💯",
  "🎉",
  "🚀",
  "💡",
  "☕",
  "🍕",
  "🎵",
];

export function ChatRoom() {
  const { selectedChatId, setSelectedChatId, chats, messagesMap, sendMessage, currentUser } =
    useApp();
  const [inputText, setInputText] = useState("");
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Audio playback state
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);

  // Voice Call state (WebRTC)
  const [callState, setCallState] = useState<"idle" | "calling" | "incoming" | "connected">("idle");
  const [callSessionId, setCallSessionId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);

  const activeChat = chats.find((c) => c.id === selectedChatId) || chats[0];
  const messages = useMemo(() => {
    return (selectedChatId ? messagesMap[selectedChatId] : null) || [];
  }, [messagesMap, selectedChatId]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Listen for incoming call sessions
  useEffect(() => {
    if (!currentUser.id || currentUser.id === "me") return;
    const q = query(
      collection(db, "callSessions"),
      where("receiverId", "==", currentUser.id),
      where("status", "==", "ringing"),
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        snapshot.forEach((docSnap) => {
          if (callState === "idle") {
            setCallSessionId(docSnap.id);
            setCallState("incoming");
          }
        });
      },
      (error: unknown) => {
        const err = error as { code?: string | number; message?: string };
        if (err?.code === "cancelled" || err?.message?.includes("CANCELLED") || err?.code === 1) {
          return;
        }
        console.warn("Call sessions listener notice:", error);
      },
    );
    return () => unsubscribe();
  }, [currentUser.id, callState]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!inputText.trim() || !selectedChatId) return;
    const textToSend = inputText.trim();
    setInputText("");
    setShowEmojiPicker(false);
    try {
      await sendMessage(selectedChatId, textToSend, "text");
    } catch (err) {
      console.error("Failed to send message:", err);
      setInputText(textToSend);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>, type: "image" | "file") {
    const file = e.target.files?.[0];
    if (!file || !selectedChatId) return;
    setShowAttachMenu(false);
    setIsUploading(true);

    try {
      const storageRef = ref(storage, `chats/${selectedChatId}/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const downloadURL = await getDownloadURL(storageRef);
      const fileSizeKb = `${Math.round(file.size / 1024)} KB`;

      await sendMessage(selectedChatId, file.name, type, downloadURL, file.name, fileSizeKb);
    } catch (err) {
      console.error("Error uploading file:", err);
      alert("Gagal mengunggah file. Pastikan Firebase Storage aktif.");
    } finally {
      setIsUploading(false);
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        await uploadAndSendAudio(audioBlob, recordingSeconds);
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      console.error("Microphone access denied:", err);
      alert("Tidak dapat mengakses mikrofon. Periksa izin browser.");
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(timerRef.current);
    }
  }

  function cancelRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(timerRef.current);
      audioChunksRef.current = [];
    }
  }

  async function uploadAndSendAudio(blob: Blob, durationSec: number) {
    if (!selectedChatId) return;
    try {
      const storageRef = ref(storage, `chats/${selectedChatId}/audio_${Date.now()}.webm`);
      await uploadBytes(storageRef, blob);
      const downloadURL = await getDownloadURL(storageRef);
      const mins = Math.floor(durationSec / 60);
      const secs = durationSec % 60;
      const durationStr = `${mins}:${secs < 10 ? "0" : ""}${secs}`;

      await sendMessage(
        selectedChatId,
        "Voice Note",
        "audio",
        downloadURL,
        "Voice Note",
        `${Math.round(blob.size / 1024)} KB`,
        durationStr,
      );
    } catch (err) {
      console.error("Error uploading voice note:", err);
      alert("Gagal mengirim voice note.");
    }
  }

  // WebRTC Voice Call Functions
  async function startVoiceCall() {
    if (!selectedChatId || !activeChat) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;

      const sessionId = `call_${Date.now()}`;
      setCallSessionId(sessionId);
      setCallState("calling");

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
      });
      peerConnectionRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = event.streams[0];
          remoteAudioRef.current.play().catch((e) => console.log(e));
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const receiverId = activeChat.memberIds?.find((id) => id !== currentUser.id) || activeChat.id;

      // Create session in Firestore
      await setDoc(doc(db, "callSessions", sessionId), {
        chatId: selectedChatId,
        callerId: currentUser.id,
        receiverId,
        status: "ringing",
        offer: { type: offer.type, sdp: offer.sdp },
        createdAt: serverTimestamp(),
      });

      // Listen for answer
      onSnapshot(doc(db, "callSessions", sessionId), async (docSnap) => {
        const data = docSnap.data();
        if (
          data &&
          data.status === "accepted" &&
          data.answer &&
          pc.signalingState === "have-local-offer"
        ) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          setCallState("connected");
        } else if (data && data.status === "rejected") {
          endCall();
          alert("Panggilan ditolak.");
        } else if (data && data.status === "ended") {
          endCall();
        }
      });
    } catch (err) {
      console.error("Error starting voice call:", err);
      alert("Gagal memulai panggilan suara. Periksa izin mikrofon.");
      endCall();
    }
  }

  async function acceptCall() {
    if (!callSessionId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
      });
      peerConnectionRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = event.streams[0];
          remoteAudioRef.current.play().catch((e) => console.log(e));
        }
      };

      const sessionSnap = await doc(db, "callSessions", callSessionId);
      // Read session offer
      onSnapshot(sessionSnap, async (docSnap) => {
        const data = docSnap.data();
        if (data && data.offer && pc.remoteDescription === null) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);

          await updateDoc(doc(db, "callSessions", callSessionId), {
            status: "accepted",
            answer: { type: answer.type, sdp: answer.sdp },
          });
          setCallState("connected");
        } else if (data && data.status === "ended") {
          endCall();
        }
      });
    } catch (err) {
      console.error("Error accepting call:", err);
      endCall();
    }
  }

  async function rejectCall() {
    if (callSessionId) {
      await updateDoc(doc(db, "callSessions", callSessionId), { status: "rejected" });
    }
    setCallState("idle");
    setCallSessionId(null);
  }

  async function endCall() {
    if (callSessionId) {
      try {
        await updateDoc(doc(db, "callSessions", callSessionId), { status: "ended" });
      } catch (e) {
        // ignore if already deleted
      }
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (peerConnectionRef.current) {
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    setCallState("idle");
    setCallSessionId(null);
  }

  function toggleMute() {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !track.enabled;
        setIsMuted(!track.enabled);
      });
    }
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-background text-foreground relative">
      {/* Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border/60 bg-background/95 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSelectedChatId(null)}
            aria-label="Kembali ke inbox"
            className="grid size-10 place-items-center rounded-full text-foreground hover:bg-card active:scale-95"
          >
            <ArrowLeft className="size-5" strokeWidth={2.2} />
          </button>
          <div className="relative">
            <img
              src={activeChat?.avatar || avatarRara}
              alt={activeChat?.name || "Chat"}
              className="size-10 rounded-full object-cover"
            />
            {activeChat?.online && (
              <span className="absolute right-0 bottom-0 size-3 rounded-full border-2 border-background bg-online" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[15px] font-semibold">
              <span>{activeChat?.name || "Chat"}</span>
              {activeChat?.verified && (
                <span className="grid size-3.5 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
              )}
            </div>
            <p className="text-[12px] text-muted-foreground">
              {activeChat?.online ? "Online" : "Offline"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={startVoiceCall}
            aria-label="Panggilan suara"
            className="grid size-10 place-items-center rounded-full text-foreground hover:bg-card active:scale-95"
          >
            <Phone className="size-[18px]" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => alert("Panggilan video tersedia melalui WebRTC.")}
            aria-label="Panggilan video"
            className="grid size-10 place-items-center rounded-full text-foreground hover:bg-card active:scale-95"
          >
            <Video className="size-5" strokeWidth={2} />
          </button>
        </div>
      </header>

      {/* Messages Stream */}
      <main className="flex-1 overflow-y-auto px-4 py-4 pb-24 space-y-3">
        {messages.length === 0 ? (
          <div className="py-20 text-center text-sm text-muted-foreground">
            Belum ada pesan. Mulai percakapan sekarang!
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.senderId === currentUser.id || msg.senderId === "me";
            return (
              <div key={msg.id} className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed shadow-sm ${
                    isMe
                      ? "bg-primary text-primary-foreground rounded-br-xs"
                      : "bg-card text-card-foreground rounded-bl-xs border border-border/50"
                  }`}
                >
                  {/* Message Type Handling */}
                  {msg.messageType === "image" ? (
                    <div className="space-y-1.5">
                      <img
                        src={msg.fileUrl}
                        alt={msg.fileName || "Gambar"}
                        onClick={() => setPreviewImage(msg.fileUrl || null)}
                        className="max-h-48 w-full rounded-xl object-cover cursor-pointer hover:opacity-95"
                      />
                      {msg.text && msg.text !== msg.fileName && <p>{msg.text}</p>}
                    </div>
                  ) : msg.messageType === "file" ? (
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-background/20 text-accent">
                        <FileText className="size-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-xs">{msg.fileName}</p>
                        <p className="text-[10px] opacity-80">{msg.fileSize}</p>
                      </div>
                      <a
                        href={msg.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="grid size-8 shrink-0 place-items-center rounded-full bg-background/20 hover:bg-background/30"
                      >
                        <Download className="size-4" />
                      </a>
                    </div>
                  ) : msg.messageType === "audio" ? (
                    <div className="flex items-center gap-3 min-w-[180px]">
                      <button
                        type="button"
                        onClick={() => {
                          if (playingAudioUrl === msg.fileUrl) {
                            audioElementRef.current?.pause();
                            setPlayingAudioUrl(null);
                          } else {
                            if (audioElementRef.current) {
                              audioElementRef.current.pause();
                            }
                            const audio = new Audio(msg.fileUrl);
                            audioElementRef.current = audio;
                            audio.play();
                            setPlayingAudioUrl(msg.fileUrl || null);
                            audio.onended = () => setPlayingAudioUrl(null);
                          }
                        }}
                        className="grid size-9 shrink-0 place-items-center rounded-full bg-background/20 hover:bg-background/30"
                      >
                        {playingAudioUrl === msg.fileUrl ? (
                          <Pause className="size-4" />
                        ) : (
                          <Play className="size-4 fill-current" />
                        )}
                      </button>
                      <div className="flex-1">
                        <div className="text-xs font-medium">
                          Voice Note ({msg.duration || "0:00"})
                        </div>
                        <div className="h-1.5 w-full bg-background/20 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-accent w-2/3" />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                  )}

                  <div
                    className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                      isMe ? "text-primary-foreground/80" : "text-muted-foreground"
                    }`}
                  >
                    <span>{msg.time}</span>
                    {isMe && <CheckCheck className="size-3.5 text-accent" strokeWidth={2.2} />}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </main>

      {/* Recording Overlay */}
      {isRecording && (
        <div className="absolute inset-x-0 bottom-20 z-30 mx-4 flex items-center justify-between rounded-2xl bg-card p-4 border border-border shadow-2xl">
          <div className="flex items-center gap-3">
            <span className="size-3 rounded-full bg-destructive animate-pulse" />
            <span className="text-sm font-semibold text-foreground">
              Merekam suara... {Math.floor(recordingSeconds / 60)}:
              {recordingSeconds % 60 < 10 ? "0" : ""}
              {recordingSeconds % 60}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelRecording}
              className="grid size-9 place-items-center rounded-full bg-muted text-destructive hover:bg-destructive/20"
            >
              <X className="size-4" />
            </button>
            <button
              type="button"
              onClick={stopRecording}
              className="glow-pill-active grid size-9 place-items-center rounded-full bg-primary text-primary-foreground"
            >
              <Send className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Emoji Picker Popup */}
      {showEmojiPicker && (
        <div className="absolute bottom-20 left-4 right-4 z-30 rounded-3xl bg-card p-4 border border-border shadow-2xl max-h-60 overflow-y-auto">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-border">
            <span className="text-xs font-semibold text-muted-foreground">Pilih Emoji</span>
            <button
              type="button"
              onClick={() => setShowEmojiPicker(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="grid grid-cols-10 gap-2 text-xl text-center">
            {EMOJI_LIST.map((emoji, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setInputText((prev) => prev + emoji)}
                className="p-1 rounded-lg hover:bg-muted transition-colors"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Attachment Menu Popup */}
      {showAttachMenu && (
        <div className="absolute bottom-20 left-4 right-4 z-30 rounded-3xl bg-card p-4 border border-border shadow-2xl flex justify-around">
          <label className="flex flex-col items-center gap-2 cursor-pointer p-3 rounded-2xl hover:bg-muted transition-colors">
            <span className="grid size-12 place-items-center rounded-full bg-primary/20 text-accent">
              <ImageIcon className="size-6" />
            </span>
            <span className="text-xs font-medium text-foreground">Gambar</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileUpload(e, "image")}
            />
          </label>

          <label className="flex flex-col items-center gap-2 cursor-pointer p-3 rounded-2xl hover:bg-muted transition-colors">
            <span className="grid size-12 place-items-center rounded-full bg-primary/20 text-accent">
              <FileText className="size-6" />
            </span>
            <span className="text-xs font-medium text-foreground">Dokumen / File</span>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
              className="hidden"
              onChange={(e) => handleFileUpload(e, "file")}
            />
          </label>
        </div>
      )}

      {/* Input Footer */}
      <footer className="sticky bottom-0 z-25 border-t border-border/60 bg-background/95 px-4 py-3 backdrop-blur-md">
        <form onSubmit={handleSend} className="flex items-center gap-2">
          <div className="relative flex flex-1 items-center rounded-full border border-border bg-card px-4 py-2 text-[14px] focus-within:border-accent">
            <button
              type="button"
              onClick={() => {
                setShowEmojiPicker(!showEmojiPicker);
                setShowAttachMenu(false);
              }}
              aria-label="Tambah emoji"
              className="mr-2 text-muted-foreground hover:text-foreground"
            >
              <Smile className="size-5" strokeWidth={2} />
            </button>
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isUploading ? "Mengunggah file..." : "Ketik pesan..."}
              disabled={isUploading}
              className="w-full bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(!showAttachMenu);
                setShowEmojiPicker(false);
              }}
              aria-label="Lampirkan file"
              className="ml-2 text-muted-foreground hover:text-foreground"
            >
              <Paperclip className="size-5" strokeWidth={2} />
            </button>
          </div>

          {inputText.trim() ? (
            <button
              type="submit"
              aria-label="Kirim pesan"
              className="glow-pill-active grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform hover:opacity-95 active:scale-95"
            >
              <Send className="size-5" strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              aria-label="Kirim voice note"
              className="glow-pill-active grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform hover:opacity-95 active:scale-95"
            >
              <Mic className="size-5" strokeWidth={2} />
            </button>
          )}
        </form>
      </footer>

      {/* Image Preview Modal */}
      {previewImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-md">
          <div className="relative max-w-2xl w-full flex flex-col items-center">
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute -top-12 right-0 grid size-10 place-items-center rounded-full bg-card text-foreground hover:bg-muted"
            >
              <X className="size-6" />
            </button>
            <img
              src={previewImage}
              alt="Preview"
              className="max-h-[80vh] w-auto rounded-2xl object-contain shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Voice Call Overlay */}
      {(callState === "calling" || callState === "incoming" || callState === "connected") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-lg">
          <div className="w-full max-w-sm rounded-3xl bg-card p-6 border border-border shadow-2xl text-center flex flex-col items-center">
            <img
              src={activeChat?.avatar || avatarRara}
              alt="Avatar"
              className="size-24 rounded-full object-cover ring-4 ring-primary/40 mb-4"
            />
            <h2 className="text-xl font-bold text-foreground">{activeChat?.name}</h2>
            <p className="mt-1 text-sm text-accent font-medium">
              {callState === "calling" && "Memanggil..."}
              {callState === "incoming" && "Panggilan suara masuk..."}
              {callState === "connected" && "Terhubung (WebRTC Audio)"}
            </p>

            <audio ref={remoteAudioRef} autoPlay />

            <div className="mt-8 flex gap-4 w-full justify-center">
              {callState === "incoming" ? (
                <>
                  <button
                    type="button"
                    onClick={rejectCall}
                    className="flex-1 h-12 rounded-full bg-destructive text-destructive-foreground font-semibold flex items-center justify-center gap-2 shadow-lg"
                  >
                    <PhoneOff className="size-5" /> Tolak
                  </button>
                  <button
                    type="button"
                    onClick={acceptCall}
                    className="flex-1 h-12 rounded-full bg-online text-white font-semibold flex items-center justify-center gap-2 shadow-lg"
                  >
                    <Phone className="size-5" /> Terima
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={`grid size-12 place-items-center rounded-full border border-border ${
                      isMuted
                        ? "bg-destructive text-destructive-foreground"
                        : "bg-background text-foreground"
                    }`}
                  >
                    {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={endCall}
                    className="grid size-12 place-items-center rounded-full bg-destructive text-destructive-foreground hover:opacity-90 shadow-lg"
                  >
                    <PhoneOff className="size-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
