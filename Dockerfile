FROM node:22.24.0 AS builder


RUN mkdir /code

WORKDIR /code

COPY package.json package-lock.json /code/

RUN --mount=type=cache,target=/root/.npm npm ci

COPY . /code

RUN npm run build

FROM nginx AS web

COPY --from=builder /code/build /usr/share/nginx/html
