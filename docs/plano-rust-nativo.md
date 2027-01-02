# Plano · Saída do Node.js embutido para Rust nativo

Este documento descreve a arquitetura-alvo e a trilha incremental para eliminar o binário Node.js embutido (`runtime/node`) do `pata-desktop`, consolidando o serviço local dentro do próprio executável Tauri 2 em Rust.

## Motivação

Hoje o instalador empacota:
1. O host Tauri 2 (`native/desktop`)
2. Um binário completo do Node.js (`~80–100 MB` descomprimido)
3. `node-screenshots` (addon nativo Rust/N-API via Node!), `pngjs`, `jpeg-js` e os módulos `.cjs`
4. O `cua-driver`

Ou seja, o aplicativo já roda Rust no host Tauri e Rust por baixo do `node-screenshots`, mas paga o custo de um processo Node.js intermediário, IPC por JSON em stdin/stdout e empacotamento duplicado.

## Arquitetura-alvo

Um único binário Rust/Tauri (`pata-desktop`) com módulos internos bem separados:

- `core/pairing.rs`: chaves Ed25519 (`ed25519-dalek`), pareamento local/SSH, arquivo `~/.pata/session.json`, histórico e revogação.
- `core/policy.rs`: modos (`Livre`, `Protegido`, `Assistente`), preferências (`~/.pata/preferences.json`), janelas autorizadas e máscaras de privacidade.
- `core/imaging.rs`: captura de monitores (`xcap` — mesma base Rust do `node-screenshots`), decodificação/codificação PNG/JPEG (`image` / `png`), aplicação de máscaras em memória e delta de frames.
- `core/driver.rs`: cliente JSON-RPC do `cua-driver` (processo filho gerenciado diretamente pelo Rust) + guarda Win32 (`foregroundHit` via crate `windows` em vez de subprocesso PowerShell).
- `core/broker.rs`: servidor local (socket Unix / Named Pipe no Windows) falando o mesmo protocolo JSON do `relay.cjs` para manter compatibilidade total com plugins existentes (`texugueiro`, `texugueiro-ssh`, Claude Code e Codex).
- `core/session.rs`: detecção nativa de bloqueio de tela/suspensão (Win32 `WTSRegisterSessionNotification`, macOS `NSWorkspace` / `ioreg`, Linux `logind` D-Bus).
- `core/updates.rs`: verificação de releases no GitHub (`reqwest`) com verificação SHA-256 e relançamento.
- `ui/` + `tray`: comunicam-se diretamente com o estado em memória via comandos e eventos Tauri (sem processo filho Node.js).

## Fases de migração incremental (baixo risco)

### Fase 1 · Captura de tela, máscaras e delta em Rust
- Mover `images.cjs`, `privacy.cjs`, `displays.cjs` e `feedback-delta.cjs` para Rust (`xcap` + `png`).
- **Ganho imediato:** remove `node-screenshots` (addon nativo), `pngjs` e `jpeg-js` de `native/service/package.json`.
- **Critério de pronto:** testes equivalentes a `privacy.test.ts`, `displays.test.ts` e `feedback-delta.test.ts` passando em `cargo test`.

### Fase 2 · Broker, pareamento Ed25519 e preferências em Rust
- Portar `pairing.cjs`, `broker.cjs`, `modes.cjs`, `tray-preferences.cjs` e `diagnostics.cjs` para Rust preservando exatamente o formato em disco de `~/.pata/` e o protocolo de fio do `relay.cjs`.
- **Critério de pronto:** clientes existentes (`relay.cjs` sem alteração) pareiam, autenticam e operam contra o broker Rust.

### Fase 3 · Driver, guard Win32 e sessão nativa em Rust
- Portar `driver.cjs`, `computer.cjs`, `tools.cjs`, `guard.cjs`, `guard-windows.cjs`, `session.cjs` e `activity-windows.cjs`.
- Substituir scripts PowerShell de sessão/atividade/guarda por chamadas diretas Win32 via crate `windows`.
- **Critério de pronto:** suíte E2E no CI (Windows x64/ARM64 + Linux) verde sem Node.js no pacote.

### Fase 4 · Voz e atualizações + remoção do runtime Node.js
- Portar `voice.cjs`, `voice-chat.cjs`, `commands.cjs`, `check-updates.cjs` e `install-update.cjs`.
- Remover `runtime/node`, `native/service/` e `desktop/*.cjs` do empacotamento; manter o `relay.cjs` (ou substituir por subcomando `--relay` do próprio binário `pata-desktop`!).

## Bônus arquitetural na Fase 4
Transformar o próprio executável `pata-desktop --relay` no conector MCP por stdio elimina também a necessidade de Node.js para rodar o conector no cliente do usuário.

## Riscos principais e mitigações
- **Compatibilidade de pareamento existente:** manter testes de vetor cruzado (chaves geradas em Node sendo verificadas em Rust e vice-versa) antes de trocar o broker.
- **Captura em Linux Wayland/X11 e Windows ARM64:** validar `xcap` no CI nas 6 plataformas antes de remover `node-screenshots`.
- **Voz no Windows:** manter o provedor `System.Speech` (via WinRT/SAPI em Rust ou helper dedicado) testado no runner Windows antes de cortar `voice.cjs`.
