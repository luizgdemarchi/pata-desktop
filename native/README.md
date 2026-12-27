# Pata Preview

Versão de teste para a migração do Pata. O executável é um servidor MCP local por stdio com uma janela de revisão Tauri. O aplicativo Electron continua sendo a distribuição estável.

## Compilar

Use Node 22 para o teste da interface, Rust estável e os [pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/) para seu sistema. A partir da raiz, execute

```sh
node --test native/tests/review.test.cjs
cargo test --locked --manifest-path native/Cargo.toml
cargo build --release --manifest-path native/app/Cargo.toml
```

O motor nativo deve ser o da sua plataforma, preparado pelo processo de desenvolvimento do Pata. Confira o nome em `desktop/driver/entry.txt`. Configure o cliente MCP de teste com caminhos absolutos para o executável e o motor. No Windows use a extensão .exe.

```json
{
  "mcpServers": {
    "pata-preview": {
      "command": "/projetos/pata-desktop/native/app/target/release/pata-preview",
      "env": {
        "PATA_DRIVER": "/projetos/pata-desktop/desktop/driver/cua-driver",
        "PATA_MASKS": "[[0,0,100,8]]"
      }
    }
  }
}
```

Use apenas um cliente local de confiança. Esta instância não lê o pareamento, os modos ou as máscaras de ~/.pata. Cada máscara contém x, y, largura e altura em porcentagens da janela. O exemplo cobre os 8% superiores. Omitir PATA_MASKS deixa a imagem inteira visível. Uma configuração inválida impede o envio de imagens. Não há acesso SSH nem comandos de entrada.

## Verificar em sessão gráfica

1. Abra uma janela sem dados sensíveis. Peça ao cliente para executar `list_windows`. Recuse e confirme que o cliente só recebeu o erro.
2. Repita e gere a prévia. Verifique os nomes dos aplicativos e identificadores antes de enviar.
3. Peça `screenshot` com o campo numérico `window`. Confira a faixa preta na prévia. Clique na imagem para ampliar. Pressione Escape para recusar. Repita e envie uma vez.
4. Deixe um pedido sem resposta por 60 segundos e verifique a recusa. Fechar a janela encerra o servidor.

Os dois pedidos de autorização expiram separadamente. A captura usa um processo novo por operação. Nenhuma imagem é gravada em arquivo pelo núcleo. A saída é sempre uma imagem PNG completa, sem árvore de acessibilidade.

## Antes de substituir o Electron

Faltam a integração com o pareamento existente, os controles da bandeja, bloqueio na suspensão, parada global, operações de entrada, capturas de monitor, recortes incrementais, voz, atualizações e instaladores. Mantenha o Preview separado da distribuição estável até testar essas funções.

Para comparar desempenho, use a mesma máquina, janela e resolução. Meça a memória da árvore inteira após 60 segundos em repouso, o tempo até a primeira resposta MCP e a duração de 30 capturas, separando o tempo de revisão humana. Compare os instaladores da mesma arquitetura quando disponíveis.
