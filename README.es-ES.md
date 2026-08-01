

# Pitch99

### Tienes 99 problemas. Pero este *pitch* no es uno.

> Generador de pitches impulsado por IA que transforma tu producto en una presentación pulida de 99 segundos, completa con investigación de mercado, diapositivas animadas, puntos clave y preparación para preguntas y respuestas.

[![Live](https://img.shields.io/badge/Live-pitch99.help-orange?style=for-the-badge)](https://pitch99.help)
[![GitHub](https://img.shields.io/badge/GitHub-adambkovacs%2Fpitch99-black?style=for-the-badge&logo=github)](https://github.com/adambkovacs/pitch99)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)

---

![Pitch99 Hero](docs/screenshots/hero.png)

---

## El Problema

Los fundadores dedican **más de 40 horas** a crear sus pitch decks. En promedio, presentan **40 veces** antes de cerrar una ronda. Los inversores dedican solo **2 minutos y 24 segundos** a revisar cada deck. Y **el 97% de los pitches no obtienen financiación**.

Distintos públicos requieren pitches diferentes: inversores, clientes, socios. Cada. Sola. Vez.

## La Solución

Pitch99 toma el doloroso proceso de más de 40 horas y lo comprime en **minutos**. Tú aportas tu producto. Pitch99 aporta la investigación, la historia, las diapositivas y la confianza.

**Cómo funciona:**

1. **Recolección** -- Sube tu repositorio de GitHub, URL del sitio web, perfil de LinkedIn o carga documentos
2. **Enriquecimiento** -- La IA extrae y analiza tu producto, perfil del fundador y marca
3. **Investigación** -- Investigación de mercado en tiempo real: TAM/SAM/SOM, competidores, ICP, tendencias del sector
4. **Generación** -- 5 diapositivas HTML animadas con puntos clave, indicadores de tiempo y preparación para preguntas y respuestas

---

## Construido en Vivo en Founders Live

Este proyecto se construyó desde cero en **2 horas** en [Founders Live Build: Seattle](https://www.founderslive.com) el 26 de marzo de 2026. Cinco desarrolladores tuvieron 2 horas para crear una aplicación usando herramientas de IA, y luego presentarla en 99 segundos ante la audiencia.

**Creador:** [Adam Kovacs](https://www.linkedin.com/in/adambkovacs/) -- Cofundador, AI Enablement Academy

---

## Características

| Característica | Descripción |
|---------|-------------|
| **Entrada multi-fuente** | Repositorio de GitHub, sitio web del producto, perfil de LinkedIn, carga de archivos (PDF, DOCX, PPTX) |
| **Investigación de mercado con IA** | Análisis TAM/SAM/SOM, mapeo de competidores, definición de ICP mediante Perplexity Sonar Pro |
| **Diapositivas HTML animadas** | 5 diapositivas optimizadas para una presentación de 99 segundos, animadas con GSAP + Framer Motion |
| **Puntos clave** | Guiones por diapositiva con indicadores de tiempo para una entrega segura |
| **Preparación de preguntas y respuestas** | Preguntas anticipadas de la audiencia con respuestas sugeridas |
| **Enlaces compartibles** | Cada pitch generado obtiene una URL única para compartirla con cualquier persona |

---

## Stack Tecnológico

| Capa | Tecnología | Propósito |
|-------|------------|---------|
| Marco de trabajo | Next.js 16, React 19 | Aplicación full-stack |
| Estilos | Tailwind CSS 4, Framer Motion, GSAP | Diseño + animaciones |
| Base de datos | Convex | Backend en tiempo real como servicio |
| IA -- Agéntica | Grok 4.20 Multi-Agent (vía OpenRouter) | Generación de narrativa y diapositivas |
| IA -- Investigación | Perplexity Sonar Pro Search (vía OpenRouter) | Investigación de mercado |
| Enriquecimiento | Apify | Extracción de perfiles de LinkedIn |
| Alojamiento | Vercel | Implementación + CI/CD |

---

## Primeros Pasos

```bash
git clone https://github.com/adambkovacs/pitch99.git
cd pitch99
pnpm install
cp .env.example .env  # Add your API keys
pnpm dev
```

### Variables de Entorno

| Variable | Descripción |
|----------|-------------|
| `OPENROUTER_API_KEY` | Clave API para OpenRouter (enrutamiento a Grok + Perplexity) |
| `APIFY_API_KEY` | Clave API para la extracción de LinkedIn de Apify |
| `NEXT_PUBLIC_CONVEX_URL` | URL de implementación de Convex |
| `CONVEX_DEPLOYMENT` | Identificador de implementación de Convex |

---

## Estructura del Proyecto

```
src/
  app/
    page.tsx                    # Presentación de diapositivas del pitch (página principal)
    intake/page.tsx             # Formulario de entrada multietapa
    pitch/demo/page.tsx         # Visor de pitch dinámico
    api/pitch/
      enrich/route.ts           # Enriquecimiento de GitHub + sitio web + LinkedIn
      research/route.ts         # Investigación de mercado vía Perplexity
      generate/route.ts         # Generación de diapositivas vía Grok
  components/
    slides/
      SlidePresentation.tsx     # Navegador horizontal de diapositivas
      SlideTemplate.tsx         # Bloques de construcción reutilizables de diapositivas
      Pitch99Slides.tsx         # El pitch sobre el propio Pitch99
      MarketChart.tsx           # Gráficos de barras animados
      AnimatedCounter.tsx       # Animación de conteo de números
  lib/
    openrouter.ts               # Cliente API de OpenRouter
    apify.ts                    # Cliente LinkedIn de Apify
convex/
  schema.ts                     # Esquema de base de datos (tabla de pitches)
  pitches.ts                    # Consultas + mutaciones
docs/
  plans/PRD.md                  # Documento de Requisitos del Producto
  plans/DEV-PLAN.md             # Plan de desarrollo por fases (65 tareas, 6 fases)
  adr/                          # 4 Registros de Decisiones de Arquitectura
  TALKING-POINTS.md             # Guion completo del pitch de 99 segundos + FAQ
  CUE-CARD.md                   # Tarjeta de referencia condensada para el presentador
```

---

## Desarrollo

```bash
pnpm dev          # Servidor de desarrollo (Turbopack)
pnpm build        # Construcción para producción
pnpm test         # Ejecutar pruebas (19 pruebas, Vitest)
pnpm lint         # Lint (ESLint)
```

### Pruebas

4 archivos de prueba, enfoque London School (simulación en los límites):

| Prueba | Cobertura |
|------|----------|
| `SlidePresentation.test.tsx` | Navegación, teclado, táctil, barra de progreso |
| `AnimatedCounter.test.tsx` | Animación de números, prefijo/sufijo |
| `MarketChart.test.tsx` | Renderizado de gráficos, visualización de datos |
| `openrouter.test.ts` | Cliente API, encabezados, manejo de errores |

---

## Enlaces

- **Aplicación en vivo:** [pitch99.help](https://pitch99.help)
- **GitHub:** [github.com/adambkovacs/pitch99](https://github.com/adambkovacs/pitch99)
- **Founders Live:** [founderslive.com](https://www.founderslive.com)
- **Creador:** [linkedin.com/in/adambkovacs](https://www.linkedin.com/in/adambkovacs/)

---

## Licencia

[MIT](LICENSE)
