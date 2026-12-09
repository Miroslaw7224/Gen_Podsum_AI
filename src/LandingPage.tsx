import React, { useEffect } from 'react';
import './LandingPage.css';

interface LandingPageProps {
  onStartApp: () => void;
}

const LandingPage: React.FC<LandingPageProps> = ({ onStartApp }) => {
  useEffect(() => {
    const observerOptions = {
      threshold: 0.1,
      rootMargin: '0px 0px -100px 0px'
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).style.opacity = '1';
          (entry.target as HTMLElement).style.transform = 'translateY(0)';
        }
      });
    }, observerOptions);

    document.querySelectorAll('.feature-card, .ps-card, .arch-node').forEach(el => {
      (el as HTMLElement).style.opacity = '0';
      (el as HTMLElement).style.transform = 'translateY(30px)';
      (el as HTMLElement).style.transition = 'all 0.6s ease-out';
      observer.observe(el);
    });

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const anchor = target.closest('a');
      const href = anchor?.getAttribute('href');
      if (href?.startsWith('#')) {
        e.preventDefault();
        const targetElement = document.querySelector(href);
        if (targetElement) {
          targetElement.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
        }
      }
    };

    document.addEventListener('click', handleClick);

    return () => {
      observer.disconnect();
      document.removeEventListener('click', handleClick);
    };
  }, []);

  return (
    <div className="landing-page">
      <section className="hero">
        <div className="container">
          <div className="hero-content">
            <div className="hero-text">
              <div className="status-badge fade-in-up">
                V2 Ready - AI Powered
              </div>
              <h1 className="fade-in-up delay-1">Gen Podsum AI</h1>
              <p className="tagline fade-in-up delay-2">
                Zamień nagrania na transkrypcje i inteligentne streszczenia w sekundy
              </p>
              <p className="description fade-in-up delay-3">
                Wrzuć plik audio lub wideo, a AI automatycznie wygeneruje pełną transkrypcję, 
                zwięzłe streszczenie i listę najważniejszych punktów. Oszczędź godziny na przeglądaniu nagrań.
              </p>
              <div className="cta-group fade-in-up delay-4">
                <button onClick={onStartApp} className="btn btn-primary">
                  <span>Wypróbuj aplikację</span>
                  <span>→</span>
                </button>
                <a href="#features" className="btn btn-secondary">
                  <span>Zobacz możliwości</span>
                  <span>↓</span>
                </a>
              </div>
            </div>
            <div className="hero-visual fade-in-up delay-2">
              <div className="app-preview">
                <div className="browser-dots">
                  <div className="dot dot-red"></div>
                  <div className="dot dot-yellow"></div>
                  <div className="dot dot-green"></div>
                </div>
                <div className="preview-content">
                  <div className="upload-zone">
                    <div className="upload-icon">📁</div>
                    <div>Przeciągnij plik audio/wideo</div>
                  </div>
                  <div className="result-preview">
                    <h4>✓ Transkrypcja</h4>
                    <p>Pełny tekst z nagrania z dokładnością 95%+...</p>
                  </div>
                  <div className="result-preview">
                    <h4>✓ Streszczenie</h4>
                    <p>Zwięzłe podsumowanie najważniejszych informacji...</p>
                  </div>
                  <div className="result-preview">
                    <h4>✓ Kluczowe punkty</h4>
                    <p>• Punkt 1 • Punkt 2 • Punkt 3...</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="problem-solution">
        <div className="container">
          <div className="section-header">
            <h2>Problem → Rozwiązanie</h2>
            <p>Automatyzacja analizy treści audio/wideo</p>
          </div>
          <div className="ps-grid">
            <div className="ps-card problem">
              <h3>
                <span>❌</span>
                <span>Problem</span>
              </h3>
              <p>
                Przeglądanie godzinnych nagrań wykładów, spotkań czy webinarów zajmuje zbyt dużo czasu. 
                Trudno szybko znaleźć kluczowe informacje bez przewijania całego materiału. 
                Brak transkrypcji utrudnia wyszukiwanie i cytowanie.
              </p>
            </div>
            <div className="ps-card solution">
              <h3>
                <span>✓</span>
                <span>Rozwiązanie</span>
              </h3>
              <p>
                Gen Podsum AI automatycznie przetwarza nagrania używając OpenAI gpt-transcribe do transkrypcji 
                i GPT do generowania inteligentnych streszczeń. Otrzymujesz pełny tekst, zwięzłe podsumowanie 
                i listę kluczowych punktów — wszystko w kilka sekund. Możesz kopiować, pobierać i przeszukiwać wyniki.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="features" id="features">
        <div className="container">
          <div className="section-header">
            <h2>Kluczowe funkcje</h2>
            <p>Wszystko czego potrzebujesz do analizy treści multimedialnych</p>
          </div>
          <div className="features-grid">
            <div className="feature-card">
              <span className="feature-icon">🎙️</span>
              <h3>Transkrypcja AI</h3>
              <p>
                Wysoka jakość rozpoznawania mowy dzięki OpenAI gpt-transcribe. 
                Obsługa polskiego i angielskiego z dokładnością 95%+. 
                Automatyczna konwersja wideo na audio.
              </p>
            </div>
            <div className="feature-card">
              <span className="feature-icon">🤖</span>
              <h3>Inteligentne streszczenia</h3>
              <p>
                GPT analizuje transkrypcję i tworzy zwięzłe podsumowanie zachowując 
                najważniejsze informacje. Lista kluczowych punktów w formie bullet points.
              </p>
            </div>
            <div className="feature-card">
              <span className="feature-icon">🎬</span>
              <h3>Wiele formatów</h3>
              <p>
                Obsługa MP3, WAV, MP4, AVI, MOV, MKV, WebM i wielu innych. 
                Automatyczna detekcja formatu i konwersja. Limit 100MB na plik.
              </p>
            </div>
            <div className="feature-card">
              <span className="feature-icon">⚡</span>
              <h3>Szybkie przetwarzanie</h3>
              <p>
                Pasek postępu w czasie rzeczywistym. Backend Node.js z Express 
                zapewnia wydajne przetwarzanie. Automatyczne czyszczenie plików tymczasowych.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="tech-stack">
        <div className="container">
          <div className="section-header">
            <h2>Stack technologiczny</h2>
            <p>Nowoczesne technologie dla maksymalnej wydajności</p>
          </div>
          <div className="tech-grid">
            <div className="tech-tag">React 18</div>
            <div className="tech-tag">TypeScript</div>
            <div className="tech-tag">Node.js</div>
            <div className="tech-tag">Express.js</div>
            <div className="tech-tag">OpenAI gpt-transcribe</div>
            <div className="tech-tag">GPT API</div>
            <div className="tech-tag">FFmpeg</div>
            <div className="tech-tag">Multer</div>
            <div className="tech-tag">CSS3</div>
            <div className="tech-tag">REST API</div>
          </div>
        </div>
      </section>

      <section className="architecture">
        <div className="container architecture-container">
          <div className="section-header">
            <h2>Architektura systemu</h2>
            <p>Przepływ danych od uploadu do wyniku</p>
          </div>
          <div className="arch-diagram">
            <div className="arch-flow">
              <div className="arch-node">
                <div className="arch-node-icon">📤</div>
                <h4>Upload</h4>
                <p>React Frontend</p>
              </div>
              <div className="arch-arrow">→</div>
              <div className="arch-node">
                <div className="arch-node-icon">🔄</div>
                <h4>Konwersja</h4>
                <p>FFmpeg</p>
              </div>
              <div className="arch-arrow">→</div>
              <div className="arch-node">
                <div className="arch-node-icon">🎙️</div>
                <h4>Transkrypcja</h4>
                <p>OpenAI gpt-transcribe</p>
              </div>
              <div className="arch-arrow">→</div>
              <div className="arch-node">
                <div className="arch-node-icon">🧠</div>
                <h4>Analiza</h4>
                <p>GPT API</p>
              </div>
              <div className="arch-arrow">→</div>
              <div className="arch-node">
                <div className="arch-node-icon">📊</div>
                <h4>Wyniki</h4>
                <p>JSON Response</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="cta-section">
        <div className="container">
          <h2>Gotowy do wypróbowania?</h2>
          <p>Zacznij analizować swoje nagrania już teraz</p>
          <div className="cta-group" style={{ justifyContent: 'center' }}>
            <button onClick={onStartApp} className="btn btn-primary">
              <span>Uruchom aplikację</span>
              <span>→</span>
            </button>
            <a href="https://github.com/yourusername/Gen_Podsum_AI" className="btn btn-secondary" target="_blank" rel="noopener noreferrer">
              <span>Zobacz kod na GitHub</span>
              <span>↗</span>
            </a>
          </div>
        </div>
      </section>

      <footer>
        <div className="container">
          <p>© 2026 Gen Podsum AI. Zbudowane z React, Node.js i OpenAI API.</p>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
