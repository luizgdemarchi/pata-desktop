# Spec · Faxina pós-Tauri e melhorias estruturais

## Problema

Após a migração de Electron para Tauri 2 na `v0.7.0`, o repositório manteve código morto de Electron, o protótipo `pata-preview` (não mais necessário), artefatos exploratórios pesados em `marca/`, manifestos redundantes (`desktop/package.json`), verificações de versão incompletas, `ci.yml` sem `test:native` e uma UI Tauri baseada em polling a cada 350 ms em vez de eventos nativos.

## Escopo

1. **Faxina pós-Tauri (código morto e nomenclatura Electron)**
   - Remover `desktop/panel-preload.cjs`, `desktop/live-panel.cjs`, `desktop/feedback.cjs` e seus testes exclusivos (`test/unit/live-panel.test.ts`, `test/unit/feedback.test.ts`), mantendo `desktop/feedback-delta.cjs` (usado pelo serviço Tauri) com cobertura de teste.
   - Remover o default `createFeedback` / `openPanel` de Electron em `desktop/tray-controls.cjs` e limpar a nomenclatura `electron` → `host` (mantendo compatibilidade de assinatura nos testes/chamadores atualizados).
   - Limpar comentários obsoletos de Electron nos testes e referências mortas em `scripts/native-desktop.mjs` e `README.md`.

2. **Remoção do protótipo `pata-preview` e resíduos antigos**
   - Remover `native/app/`, `native/src/`, `native/Cargo.toml`, `native/Cargo.lock`, `native/README.md`, `native/tests/driver.rs`, `native/tests/review.test.cjs` e `.github/workflows/native-preview.yml`.
   - Limpar `.gitignore` (entradas órfãs de `native/app/`).
   - Limpar `.stilo/review-*.md` e `.stilo/editorial-review-*.md` antigos, mantendo `docs/ciclos/` intacto como histórico.
   - Enxugar `marca/` mantendo apenas `marca/logo/`, `marca/fontes/` e `marca/tokens.css`, removendo rascunhos/capturas exploratórias (`decisao.*`, `prancha.html`, `comparacao.png`, `toca.png`, `originais/`, `capturas/`, `plataforma.md`, `revisao.md`).

3. **Consolidação de manifestos, versões e CI**
   - Eliminar `desktop/package.json` e `desktop/package-lock.json` redundantes, usando `package.json` da raiz como fonte única de versão (atualizando `native/desktop/tauri.conf.json`, `scripts/native-desktop.mjs`, `.github/workflows/community.yml` e `test/unit/version.test.ts`).
   - Expandir `test/unit/version.test.ts` para verificar também `native/service/package.json`, `native/service/package-lock.json` e `native/desktop/Cargo.toml`.
   - Incluir execução de `native/tests/service.test.cjs` (ou teste de imagem/delta sem driver) no `.github/workflows/ci.yml`.

4. **UI Tauri por eventos push nativos**
   - Emitir evento `pata://state` a partir de `native/desktop/src/main.rs` sempre que o serviço publicar uma nova revisão de estado.
   - Atualizar `native/desktop/ui/main.js` para assinar `window.__TAURI__.event.listen("pata://state", ...)` + carga inicial única via `invoke("state", { revision: 0 })`, removendo o loop `setTimeout(poll, 350)`.
   - Manter o comportamento de janela oculta ao iniciar, exibição sob demanda e abertura automática em prompt/voz.

5. **Roadmap de saída do Node.js embutido para Rust puro**
   - Documentar plano técnico executável em `docs/plano-rust-nativo.md` para o próximo ciclo.

## Fora de escopo

- Reescrever o serviço Node.js em Rust neste PR.
- Alterar o contrato externo das ferramentas MCP ou o protocolo de pareamento Ed25519.
- Modificar `docs/ciclos/` anteriores.

## Critérios de aceite

- `npm run typecheck` passa sem erros.
- `npm test` passa 100% (incluindo `version.test.ts` cobrindo `Cargo.toml` e `native/service/package.json`, e `native-only.test.ts` validando todos os links da documentação).
- `node --test native/tests/service.test.cjs` (parte unitária sem driver, ou completo) e `cargo check --manifest-path native/desktop/Cargo.toml` passam na VM.
- Zero ocorrências de `require("electron")`, `panel-preload`, `live-panel`, `pata-preview` no código/workflows ativos.
- `native/desktop/ui/main.js` não usa mais polling por `setTimeout`.
- `docs/plano-rust-nativo.md` documenta arquitetura alvo, fases, riscos e critérios de validação.
