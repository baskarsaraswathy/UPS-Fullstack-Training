package com.rentalplatform.backend.config;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.boot.EnvironmentPostProcessor;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.context.config.ConfigDataEnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

/**
 * Automatically falls back to an embedded H2 PostgreSQL-mode datasource when working offline,
 * running without network/DNS access to Supabase PostgreSQL, or missing SUPABASE_DB_PASSWORD.
 */
public class OfflineDatabaseFallbackEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    private static final int CONNECT_CHECK_TIMEOUT_MS = 2_000;

    @Override
    public int getOrder() {
        return ConfigDataEnvironmentPostProcessor.ORDER + 10;
    }

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        List<String> profiles = Arrays.asList(environment.getActiveProfiles());
        if (profiles.contains("h2") || profiles.contains("local")) {
            return;
        }
        String autoFallback = environment.getProperty("app.datasource.auto-fallback", "true");
        if ("false".equalsIgnoreCase(autoFallback)) {
            return;
        }

        String jdbcUrl = environment.getProperty("spring.datasource.url", "");
        if (!jdbcUrl.startsWith("jdbc:postgresql://")) {
            return;
        }

        String password = environment.getProperty("spring.datasource.password", "");
        String unreachableReason = null;
        if (password == null || password.isBlank()) {
            unreachableReason = "SUPABASE_DB_PASSWORD is not configured";
        } else {
            unreachableReason = probePostgreSqlReachability(jdbcUrl);
        }

        if (unreachableReason == null) {
            return;
        }

        Map<String, Object> h2Props = new LinkedHashMap<>();
        h2Props.put(
                "spring.datasource.url",
                "jdbc:h2:mem:lendly_local;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1");
        h2Props.put("spring.datasource.username", "sa");
        h2Props.put("spring.datasource.password", "");
        h2Props.put("spring.datasource.driver-class-name", "org.h2.Driver");
        h2Props.put("spring.sql.init.mode", "always");
        h2Props.put("spring.sql.init.schema-locations", "classpath:db/schema-h2.sql");
        h2Props.put("spring.jpa.hibernate.ddl-auto", "update");
        h2Props.put("spring.jpa.properties.hibernate.dialect", "org.hibernate.dialect.H2Dialect");
        h2Props.put("spring.h2.console.enabled", "true");

        environment.getPropertySources().addFirst(new MapPropertySource("offlineH2Fallback", h2Props));
        System.err.println("[Lendly] Primary Supabase PostgreSQL unavailable ("
                + unreachableReason
                + "). Activating local H2 PostgreSQL-mode fallback database.");
    }

    private static String probePostgreSqlReachability(String jdbcUrl) {
        try {
            String withoutJdbc = jdbcUrl.substring("jdbc:".length());
            URI uri = URI.create(withoutJdbc);
            String host = uri.getHost();
            int port = uri.getPort() > 0 ? uri.getPort() : 5432;
            if (host == null || host.isBlank()) {
                return "Invalid PostgreSQL JDBC host in spring.datasource.url";
            }
            InetAddress address = InetAddress.getByName(host);
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(address, port), CONNECT_CHECK_TIMEOUT_MS);
            }
            return null;
        } catch (Exception ex) {
            return ex.getClass().getSimpleName() + ": " + ex.getMessage();
        }
    }
}
