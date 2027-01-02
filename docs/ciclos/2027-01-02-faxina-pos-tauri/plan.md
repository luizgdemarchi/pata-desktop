# Plano · Faxina pós-Tauri e melhorias estruturais

- **Spec:** `docs/ciclos/2027-01-02-faxina-pos-tauri/spec.md`
- **Commit base:** `b037434` (`main`)
- **Branch:** `refactor/faxina-pos-tauri`
- **Delegação (Enxame):** não utilizada (execução serial na VM)

## Decisões aprovadas

1. `marca/`: manter apenas `logo/`, `fontes/` e `tokens.css`; remover rascunhos/capturas exploratórias.
2. Histórico: limpar reviews antigos em `.stilo/`, manter `docs/ciclos/` intacto e iniciar ciclo novo.
3. Escopo estrutural: executar faxina + remoção de `pata-preview` + eventos push + consolidação de manifestos agora; documentar roadmap do Rust puro em `docs/plano-rust-nativo.md`.
4. Entrega: commitar, fazer push, abrir PR e realizar merge após CI verde.

## Etapas e arquivos

1. **Remover sobras do Electron e `pata-preview` + enxugar `marca/` e `.stilo/`**
   - Deletar `desktop/panel-preload.cjs`, `desktop/live-panel.cjs`, `desktop/feedback.cjs`, `test/unit/live-panel.test.ts`, `test/unit/feedback.test.ts`.
   - Criar `test/unit/feedback-delta.test.ts` preservando a cobertura do módulo ativo `desktop/feedback-delta.cjs`.
   - Atualizar `desktop/tray-controls.cjs`, `desktop/diagnostics.cjs`, `native/service/start.cjs` e testes unitários afetados para remover `electron` como dependência implícita (trocando para `host` onde aplicável).
   - Deletar `native/app/`, `native/src/`, `native/Cargo.toml`, `native/Cargo.lock`, `native/README.md`, `native/tests/driver.rs`, `native/tests/review.test.cjs`, `.github/workflows/native-preview.yml`.
   - Deletar rascunhos em `marca/` (`decisao.*`, `prancha.html`, `comparacao.png`, `toca.png`, `originais/`, `capturas/`, `plataforma.md`, `revisao.md`) e reviews antigos em `.stilo/`.
   - Atualizar `.gitignore` e `README.md` (remover menções a `native/README.md`, `pata-preview` e seção obsoleta da 0.4 se não quebrarem links; verificar `native-only.test.ts`).

2. **Consolidar manifestos, versões e CI**
   - Remover `desktop/package.json` e `desktop/package-lock.json`.
   - Apontar `native/desktop/tauri.conf.json`, `scripts/native-desktop.mjs` e `.github/workflows/community.yml` para `package.json` da raiz.
   - Atualizar `test/unit/version.test.ts` para checar raiz, `package-lock.json`, `native/service/package.json`, `native/service/package-lock.json`, `native/desktop/Cargo.toml` e manifestos de `integrations/`.
   - Atualizar `.github/workflows/ci.yml` para instalar `native/service` e rodar o teste de imagem/delta do serviço (`native/tests/service.test.cjs` ou teste dedicado sem exigir binário do driver).

3. **Trocar polling da UI Tauri por eventos push**
   - `native/desktop/src/main.rs`: usar `Emitter` (`handle.emit("pata://state", &data)`) ao receber cada revisão do serviço; manter `#[tauri::command] fn state` para hidratação inicial quando a janela é aberta sob demanda.
   - `native/desktop/ui/main.js`: assinar `window.__TAURI__.event.listen("pata://state", ({ payload }) => ...)` e fazer uma única leitura inicial com `invoke("state", { revision: 0 })`, removendo `setTimeout(poll, 350)`.

4. **Verificação e entrega**
   - Rodar `npm run typecheck`, `npm test`, `npm run desktop:prepare`, `node --test native/tests/service.test.cjs` (verificando o que depende de staging) e `cargo check --manifest-path native/desktop/Cargo.toml` (se libs GTK estiverem na VM; caso contrário registrar explicitamente).
   - Revisar `git diff` e `git status`, commitar, dar push, abrir PR, conferir CI verde e fazer merge.
