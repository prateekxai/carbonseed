> **Superseded.** The live API is the Hono / Cloudflare Workers version in [`../backend`](../backend). This
> FastAPI version is kept for `seed.py` (demo data). Do not run its server against the live database:
> it starts its own simulation loop next to the Worker's cron and would double the readings.

> The CO2 platform (ingestion, analytics, alerts, reports, simulator) is documented in [`../docs/`](../docs/README.md).

# Carbonseed Backend

Industrial IoT SaaS backend built with FastAPI and PostgreSQL.

## Setup

### 1. Install Dependencies

```bash
pip install -r requirements.txt
```

### 2. Set up PostgreSQL

Install PostgreSQL and create a database:

```bash
createdb carbonseed
createuser carbonseed --password
# Enter password: password
```

Or using Docker:

```bash
docker run --name carbonseed-db \
  -e POSTGRES_DB=carbonseed \
  -e POSTGRES_USER=carbonseed \
  -e POSTGRES_PASSWORD=password \
  -p 5432:5432 \
  -d postgres:15
```

### 3. Configure Environment

Copy `.env.example` to `.env` and update if needed:

```bash
cp .env.example .env
```

### 4. Seed Database

```bash
python seed.py
```

This creates:
- Sample factories
- Test users
- Devices
- 24 hours of sensor data
- Sample alerts

### 5. Run Server

```bash
uvicorn app.main:app --reload
```

Server runs at: http://localhost:8000

API docs at: http://localhost:8000/docs

## Test Credentials

- **Admin**: admin@carbonseed.io / admin123
- **Factory Owner**: owner@steelforge.in / password123
- **Operator**: operator@steelforge.in / password123

## API Endpoints

### Authentication
- `POST /auth/login` - Login
- `GET /auth/me` - Get current user

### Devices (industry owner)
- `GET /devices` - List the industry's devices with status
- `POST /devices` - Add a device: `{device_name, ip_address, stack_diameter_m}`
- `PUT /devices/{id}` - Edit name / IP / chimney diameter
- `POST /devices/{id}/toggle?enabled=` - Switch ON/OFF
- `DELETE /devices/{id}` - Delete

### Data Ingestion
- `POST /ingest` - One reading from a CO2 device

### Emissions, alerts, reports
- `GET /emissions/overview`, `/emissions/series`, `/emissions/comparisons`, `/emissions/live`
- `GET /alerts`, `POST /alerts/{id}/acknowledge`, `POST /alerts/{id}/resolve`
- `GET /reports/{daily|weekly|monthly|annual}?format=json|csv|html`

Full list: [docs/08-api-reference.md](../docs/08-api-reference.md).

## Device payload

Devices POST to `/ingest` with:

```json
{
  "ip_address": "192.168.10.21",
  "timestamp": "2026-12-16T17:53:04Z",
  "co2_pct": 8.6,
  "flue_temp_c": 207.5,
  "velocity_ms": 15.27,
  "pressure": 1006.2
}
```

See [docs/06-device-protocol.md](../docs/06-device-protocol.md).

## Production Considerations

- Add API key authentication for devices
- Implement rate limiting
- Add message queue (RabbitMQ/Kafka) for high-throughput
- Use TimescaleDB hypertables for better time series performance
- Add Redis for caching
- Implement proper logging and monitoring
- Add database migrations with Alembic
- Set up proper backup strategy
- Add SSL/TLS termination
- Implement retry logic for ML API calls
