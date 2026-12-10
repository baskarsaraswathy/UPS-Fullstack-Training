package com.rentalplatform.backend;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class BackendApplication {

	public static void main(String[] args) {
		if (System.getProperty("java.net.preferIPv6Addresses") == null) {
			System.setProperty("java.net.preferIPv6Addresses", "system");
		}
		SpringApplication.run(BackendApplication.class, args);
	}

}
