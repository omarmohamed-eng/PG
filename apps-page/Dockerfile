FROM node:22-slim
ENV NODE_ENV=production PORT=3000 TRUST_PROXY=1 DATA_DIR=/app/data
WORKDIR /app
COPY . .
# A version that fails its own tests never becomes an image.
RUN npm test && mkdir -p data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node","--disable-warning=ExperimentalWarning","server.js"]
