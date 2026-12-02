# Web app: Next.js standalone build
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
ARG NEXT_PUBLIC_TWINSCAN_STUDIO_URL=""
ENV NEXT_PUBLIC_TWINSCAN_STUDIO_URL=$NEXT_PUBLIC_TWINSCAN_STUDIO_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Gives sign-in throttling the connection's own address (X-Forwarded-For is trusted only with TRUST_PROXY=1).
COPY --from=build /app/scripts/client-address.cjs ./client-address.cjs
# Turns the new sign-in on or off from inside the container: docker compose exec web node scripts/sign-in.mjs on
COPY --from=build /app/scripts/sign-in.mjs ./scripts/sign-in.mjs
USER node
EXPOSE 3000
CMD ["node", "-r", "./client-address.cjs", "server.js"]
