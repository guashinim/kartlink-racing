# Guia Rápido — Gerar e Instalar o `.apk` do KartLink Racing no Android

Este guia explica passo a passo como gerar o arquivo **`.apk` instalável** do **KartLink Racing** (`apps/mobile`) gratuitamente via **Expo EAS Build (perfil `preview`)** — sem precisar pagar conta na Google Play Store — e como testá-lo junto com o painel web do Pit Wall.

---

## Pré-requisitos

- **Conta gratuita na Expo:** crie em [https://expo.dev/signup](https://expo.dev/signup).
- **Terminal no seu MacBook** dentro da pasta do projeto (`kartlink-racing`).
- *(Opcional)* Se quiser testar sincronização em tempo real com o Pit Wall, siga antes o [docs/SUPABASE_SETUP.md](file:///Users/raidhoconsultoria/Library/CloudStorage/OneDrive-Pessoal/Carro/kart/Antigravity/docs/SUPABASE_SETUP.md). Caso contrário, o `.apk` funciona **100% offline/standalone** com GPS real e com o simulador RBC embutido!

---

## Passo 1 — Fazer Login na Expo pelo Terminal

Como o login exige seu usuário e senha da Expo, execute este comando diretamente no seu terminal:

```bash
npx eas-cli login
```

Informe o e-mail/usuário e senha da sua conta gratuita criada em `expo.dev`. Você pode confirmar que está autenticado com:

```bash
npx eas-cli whoami
```

---

## Passo 2 — Vincular o Projeto (Apenas na 1ª Vez)

Entre na pasta do aplicativo Android e inicialize o vínculo EAS na sua conta gratuita:

```bash
cd apps/mobile
npx eas-cli init
```

- Quando o assistente perguntar se deseja criar um projeto `@seu-usuario/kartlink-racing`, responda **Yes (`y`)**.
- Esse comando grava automaticamente o `extra.eas.projectId` no `apps/mobile/app.json`.

> **Se você for usar o Supabase no `.apk`:** antes de disparar o build na nuvem, cadastre suas variáveis públicas no projeto EAS (ou garanta que estejam no `apps/mobile/.env` para builds locais):
> ```bash
> npx eas-cli env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value "https://SEU-PROJETO.supabase.co" --visibility plaintext
> npx eas-cli env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "SUA_CHAVE_ANON" --visibility plaintext
> ```

---

## Passo 3 — Gerar o `.apk` na Nuvem (Gratuito — Perfil `preview`)

Ainda dentro de `apps/mobile`, execute:

```bash
npx eas-cli build -p android --profile preview
```

O que acontece automaticamente:
1. O EAS compacta o monorepositório, instala os workspaces e executa o hook `eas-build-post-install` (que compila `@kartlink/core` antes do empacotamento Android).
2. Se for o primeiro build Android do projeto, o EAS perguntará **"Generate a new Android Keystore?"** — responda **Yes (`y`)** (a Expo gerencia a chave gratuitamente para você).
3. O build roda nos servidores gratuitos da Expo (~5 a 12 minutos na fila gratuita) usando o perfil `preview` configurado em [eas.json](file:///Users/raidhoconsultoria/Library/CloudStorage/OneDrive-Pessoal/Carro/kart/Antigravity/apps/mobile/eas.json) (`"buildType": "apk"`).
4. Ao terminar, o terminal exibe um **link direto de download** e um **QR Code** para o arquivo `.apk`.

---

## Passo 4 — Instalar o `.apk` no Smartphone Android

1. Aponte a câmera do seu celular Android para o **QR Code** exibido no terminal (ou abra o link do build no Chrome do celular).
2. Toque em **Download** para baixar o arquivo `kartlink-racing.apk`.
3. Toque no arquivo baixado na barra de notificações (ou no app *Arquivos / Downloads*).
4. Na primeira instalação fora da Play Store, o Android pedirá permissão:
   - Toque em **Configurações** → ative **"Permitir desta fonte"** (*Instalar apps desconhecidos*) para o navegador/gerenciador de arquivos.
   - Volte e toque em **Instalar**.
5. Ao abrir o **KartLink Racing** pela primeira vez, aceite a permissão de **Localização Precisa (GPS)** para habilitar a cronometragem na pista.

---

## Passo 5 — Testar o `.apk` com o Pit Wall (`apps/pitwall`)

1. **No notebook (Pit Wall):**
   ```bash
   npm run pitwall:dev
   ```
   Abra `http://localhost:5173/`, confirme o status **`ONLINE - SUPABASE`** (caso tenha configurado `apps/pitwall/.env`) e clique em **"Nova Sessão (Gerar Código)"** — anote o código gerado (ex.: `RBC-428`).
2. **No celular Android (app instalado):**
   - Na tela inicial (`SetupScreen`), escolha o traçado do RBC Racing, selecione **Horário** ou **Anti-horário**, marque **PAREAR PIT WALL** e digite o código **`RBC-428`**.
   - Para testar em casa antes de ir ao kartódromo, toque em **"Rodar Simulação RBC Racing"**.
   - Para testar na pista real, toque em **"INICIAR TELEMETRIA AO VIVO"** com o celular fixado no suporte em modo **Landscape (Paisagem)**.
3. **Verifique o ciclo completo:**
   - Voltas e setores S1/S2 registrados no celular aparecem em tempo real no gráfico de pace do Pit Wall.
   - Clique em **`BOX THIS LAP`** no Pit Wall → o banner vermelho/amarelo de **7 segundos** aparece no celular com vibração háptica e some automaticamente após `7.0s` (ou ao tocar em `OK`).

---

## Alternativa: Build Local no macOS (Opcional — Sem Fila na Nuvem)

Caso prefira gerar o `.apk` localmente no seu MacBook sem depender da fila gratuita da nuvem Expo, você precisará ter instalado o **Java JDK 17** e o **Android Studio / Android SDK** (`ANDROID_HOME` configurado no `~/.zshrc`). Com o Android SDK pronto, basta rodar:

```bash
cd apps/mobile
npx eas-cli build -p android --profile preview --local
```

O arquivo `.apk` final será salvo diretamente na pasta `apps/mobile/`.
