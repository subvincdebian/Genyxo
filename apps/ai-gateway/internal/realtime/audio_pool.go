package realtime

import "sync"

// PCM24kFrameBytes is 20ms of mono 24kHz 16-bit PCM audio (24000 * 0.02 * 2 = 960 bytes).
const PCM24kFrameBytes = 960

// AudioFramePool provides zero-allocation recycling of 20ms PCM16 frames on the voice hot path
// to keep GC pauses < 1ms and end-to-end latency < 300ms.
type AudioFramePool struct {
	pool sync.Pool
}

func NewAudioFramePool() *AudioFramePool {
	return &AudioFramePool{
		pool: sync.Pool{
			New: func() any {
				buf := make([]byte, PCM24kFrameBytes)
				return &buf
			},
		},
	}
}

func (p *AudioFramePool) Get() *[]byte {
	return p.pool.Get().(*[]byte)
}

func (p *AudioFramePool) Put(buf *[]byte) {
	if buf == nil || cap(*buf) < PCM24kFrameBytes {
		return
	}
	*buf = (*buf)[:PCM24kFrameBytes]
	clear(*buf)
	p.pool.Put(buf)
}
